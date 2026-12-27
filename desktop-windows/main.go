package main

import (
	"context"
	_ "embed"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"syscall"
	"time"
)

const (
	appName     = "MY KIRANA BILL"
	appVersion  = "1.0.0"
	defaultAddr = "127.0.0.1:48921"
)

//go:embed embedded/index.html
var embeddedHTML []byte

//go:embed embedded/icon.svg
var embeddedIconSVG []byte

type healthResponse struct {
	Status  string `json:"status"`
	App     string `json:"app"`
	Version string `json:"version"`
	Mode    string `json:"mode"`
	URL     string `json:"url"`
}

func main() {
	addrFlag := flag.String("addr", defaultAddr, "Local HTTP bind address (fixed port preserves IndexedDB data)")
	noLaunchFlag := flag.Bool("no-launch", false, "Start local HTTP server without launching a desktop browser window")
	flag.Parse()

	addr := *addrFlag
	if envAddr := strings.TrimSpace(os.Getenv("MY_KIRANA_ADDR")); envAddr != "" && addr == defaultAddr {
		addr = envAddr
	}
	noLaunch := *noLaunchFlag || os.Getenv("MY_KIRANA_NO_LAUNCH") == "1"
	appURL := "http://" + addr

	profileDir := resolveProfileDir()

	// Bind fixed localhost port so IndexedDB origin (http://127.0.0.1:48921)
	// remains constant across launches and shop bills persist permanently.
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		// If MyKiranaBill is already running on this port, just open/focus
		// the dedicated desktop app window and exit cleanly.
		if isOurServerRunning(appURL) {
			if !noLaunch {
				_, _ = launchAppWindow(appURL, profileDir)
			}
			os.Exit(0)
		}
		fmt.Fprintf(os.Stderr, "%s: failed to listen on %s: %v\n", appName, addr, err)
		os.Exit(1)
	}

	shutdownCh := make(chan struct{})
	var shutdownOnce sync.Once
	requestShutdown := func() {
		shutdownOnce.Do(func() {
			close(shutdownCh)
		})
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" && r.URL.Path != "/index.html" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store, no-cache, must-revalidate")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(embeddedHTML)
	})

	mux.HandleFunc("/icon.svg", serveIcon)
	mux.HandleFunc("/favicon.ico", serveIcon)

	mux.HandleFunc("/api/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_ = json.NewEncoder(w).Encode(healthResponse{
			Status:  "ok",
			App:     appName,
			Version: appVersion,
			Mode:    "desktop-windows",
			URL:     appURL,
		})
	})

	mux.HandleFunc("/api/shutdown", func(w http.ResponseWriter, r *http.Request) {
		if !isLoopbackRemote(r.RemoteAddr) {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"status":"shutting_down"}`))
		go func() {
			time.Sleep(150 * time.Millisecond)
			requestShutdown()
		}()
	})

	srv := &http.Server{
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
	}

	serverErrCh := make(chan error, 1)
	go func() {
		if serveErr := srv.Serve(ln); serveErr != nil && serveErr != http.ErrServerClosed {
			serverErrCh <- serveErr
		}
	}()

	// Handle OS termination signals gracefully.
	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, os.Interrupt, syscall.SIGTERM)
	go func() {
		<-sigCh
		requestShutdown()
	}()

	if !noLaunch {
		cmd, isDedicatedApp := launchAppWindow(appURL, profileDir)
		if cmd != nil && isDedicatedApp {
			startedAt := time.Now()
			go func() {
				_ = cmd.Wait()
				// When the isolated --user-data-dir app window stays open for at least 3s
				// and then exits, the user closed the app window -> shut down cleanly.
				// If it exits immediately (e.g. handed off to an already-open profile
				// instance), keep the local server alive cleanly.
				if time.Since(startedAt) >= 3*time.Second {
					requestShutdown()
				}
			}()
		}
	}

	select {
	case <-shutdownCh:
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = srv.Shutdown(ctx)
	case serveErr := <-serverErrCh:
		fmt.Fprintf(os.Stderr, "%s: server error: %v\n", appName, serveErr)
		os.Exit(1)
	}
}

func serveIcon(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "image/svg+xml")
	w.Header().Set("Cache-Control", "public, max-age=86400")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(embeddedIconSVG)
}

func isLoopbackRemote(remoteAddr string) bool {
	host, _, err := net.SplitHostPort(remoteAddr)
	if err != nil {
		host = remoteAddr
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func isOurServerRunning(appURL string) bool {
	client := &http.Client{Timeout: 1500 * time.Millisecond}
	resp, err := client.Get(appURL + "/api/health")
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return false
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 4096))
	if err != nil {
		return false
	}
	return strings.Contains(string(body), appName)
}

func resolveProfileDir() string {
	if runtime.GOOS == "windows" {
		if localAppData := strings.TrimSpace(os.Getenv("LOCALAPPDATA")); localAppData != "" {
			dir := filepath.Join(localAppData, "MyKiranaBill", "Profile")
			_ = os.MkdirAll(dir, 0o755)
			return dir
		}
	}
	cfgDir, err := os.UserConfigDir()
	if err != nil || strings.TrimSpace(cfgDir) == "" {
		cfgDir = os.TempDir()
	}
	dir := filepath.Join(cfgDir, "MyKiranaBill", "Profile")
	_ = os.MkdirAll(dir, 0o755)
	return dir
}

// launchAppWindow opens MY KIRANA BILL in a dedicated standalone Chromium/Edge
// app window (no browser tabs, no address bar) with an isolated profile directory
// so IndexedDB data persists permanently in %LOCALAPPDATA%\MyKiranaBill\Profile.
func launchAppWindow(appURL, profileDir string) (*exec.Cmd, bool) {
	appArgs := []string{
		"--app=" + appURL,
		"--user-data-dir=" + profileDir,
		"--window-size=1200,820",
		"--no-first-run",
		"--no-default-browser-check",
		"--disable-features=Translate",
	}

	if browserPath := findChromiumAppBrowser(); browserPath != "" {
		cmd := exec.Command(browserPath, appArgs...)
		if err := cmd.Start(); err == nil {
			return cmd, true
		}
	}

	// Fallback: open via system default handler if Edge/Chrome are unavailable.
	var fallback *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		fallback = exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", appURL)
	case "darwin":
		fallback = exec.Command("open", appURL)
	default:
		fallback = exec.Command("xdg-open", appURL)
	}
	if err := fallback.Start(); err == nil {
		return fallback, false
	}
	return nil, false
}

func findChromiumAppBrowser() string {
	if runtime.GOOS == "windows" {
		localAppData := os.Getenv("LOCALAPPDATA")
		programFiles := os.Getenv("ProgramFiles")
		if programFiles == "" {
			programFiles = `C:\Program Files`
		}
		programFilesX86 := os.Getenv("ProgramFiles(x86)")
		if programFilesX86 == "" {
			programFilesX86 = `C:\Program Files (x86)`
		}

		candidates := []string{
			// 1. Microsoft Edge (preinstalled on Windows 10 & Windows 11)
			filepath.Join(programFilesX86, "Microsoft", "Edge", "Application", "msedge.exe"),
			filepath.Join(programFiles, "Microsoft", "Edge", "Application", "msedge.exe"),
			filepath.Join(localAppData, "Microsoft", "Edge", "Application", "msedge.exe"),
			// 2. Google Chrome fallback
			filepath.Join(programFiles, "Google", "Chrome", "Application", "chrome.exe"),
			filepath.Join(programFilesX86, "Google", "Chrome", "Application", "chrome.exe"),
			filepath.Join(localAppData, "Google", "Chrome", "Application", "chrome.exe"),
			// 3. Brave fallback
			filepath.Join(programFiles, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
			filepath.Join(localAppData, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
		}
		for _, candidate := range candidates {
			if candidate == "" {
				continue
			}
			if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
				return candidate
			}
		}
		for _, bin := range []string{"msedge.exe", "chrome.exe"} {
			if p, err := exec.LookPath(bin); err == nil {
				return p
			}
		}
		return ""
	}

	// Non-Windows fallback (Linux/macOS development)
	for _, bin := range []string{"microsoft-edge", "google-chrome", "chromium", "chromium-browser"} {
		if p, err := exec.LookPath(bin); err == nil {
			return p
		}
	}
	return ""
}

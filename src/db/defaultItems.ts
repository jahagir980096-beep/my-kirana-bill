import type { GroceryItem, ShopSettings } from '../types';

export const DEFAULT_GROCERY_ITEMS: Omit<GroceryItem, 'createdAt' | 'updatedAt'>[] = [
  {
    id: 'item-rice',
    nameEn: 'Rice',
    nameNe: 'चामल',
    price: 100,
    unit: 'KG',
  },
  {
    id: 'item-dal',
    nameEn: 'Dal',
    nameNe: 'दाल',
    price: 160,
    unit: 'KG',
  },
  {
    id: 'item-wheat-flour',
    nameEn: 'Wheat Flour',
    nameNe: 'आटा',
    price: 80,
    unit: 'KG',
  },
  {
    id: 'item-sugar',
    nameEn: 'Sugar',
    nameNe: 'चिनी',
    price: 110,
    unit: 'KG',
  },
  {
    id: 'item-salt',
    nameEn: 'Salt',
    nameNe: 'नुन',
    price: 30,
    unit: 'Packet',
  },
  {
    id: 'item-cooking-oil',
    nameEn: 'Cooking Oil',
    nameNe: 'तेल',
    price: 260,
    unit: 'Liter',
  },
  {
    id: 'item-potato',
    nameEn: 'Potato',
    nameNe: 'आलु',
    price: 60,
    unit: 'KG',
  },
  {
    id: 'item-onion',
    nameEn: 'Onion',
    nameNe: 'प्याज',
    price: 90,
    unit: 'KG',
  },
  {
    id: 'item-tomato',
    nameEn: 'Tomato',
    nameNe: 'टमाटर',
    price: 80,
    unit: 'KG',
  },
  {
    id: 'item-gram',
    nameEn: 'Gram',
    nameNe: 'चना',
    price: 150,
    unit: 'KG',
  },
  {
    id: 'item-tea',
    nameEn: 'Tea',
    nameNe: 'चिया',
    price: 120,
    unit: 'Packet',
  },
  {
    id: 'item-spices',
    nameEn: 'Spices',
    nameNe: 'मसला',
    price: 50,
    unit: 'Packet',
  },
];

export const DEFAULT_SHOP_SETTINGS: ShopSettings = {
  id: 'shop_settings',
  shopNameEn: 'MY KIRANA STORE',
  shopNameNe: 'किराना पसल',
  address: 'Kathmandu, Nepal',
  phone: '',
  panVatNumber: '',
  currency: 'NPR',
  defaultLanguage: 'en',
  printer: {
    paperSize: '58mm',
    connectionType: 'browser',
    autoPrint: false,
  },
};

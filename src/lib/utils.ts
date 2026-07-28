import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export const PASSWORD_CHANGE_URL_INVALID = "Tautan ganti password tidak valid, hubungi admin.";

export function isHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

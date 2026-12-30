import React from 'react';
import { AppWindow, File, FileCode, FileImage, FileSpreadsheet, FileText } from 'lucide-react';

const ICONS = [
  [/\.html?$/i, AppWindow],
  [/\.(svg|png|jpe?g|gif|webp|avif|bmp|ico)$/i, FileImage],
  [/\.(csv|xlsx?)$/i, FileSpreadsheet],
  [/\.(mdx?|txt|pdf|docx?|pptx?)$/i, FileText],
  [/\.(ts|tsx|js|jsx|mjs|cjs|css|scss|json|py|rs|go|java|kt|swift|c|h|cpp|cs|rb|php|sh|ps1|sql|vue|svelte|ya?ml|toml)$/i, FileCode],
] as const;

export function FileIcon({ path, size }: { path: string; size: number }) {
  const Icon = ICONS.find(([pattern]) => pattern.test(path))?.[1] ?? File;
  return <Icon size={size} strokeWidth={1.6} className="shrink-0" />;
}

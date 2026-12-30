import React from 'react';
import { AppWindow, File, FileAudio, FileCode, FileImage, FileSpreadsheet, FileText, FileVideo, Workflow } from 'lucide-react';

const ICONS = [
  [/\.html?$/i, AppWindow],
  [/\.(svg|png|jpe?g|gif|webp|avif|bmp|ico)$/i, FileImage],
  [/\.(mmd|mermaid)$/i, Workflow],
  [/\.(mp4|m4v|webm|mov)$/i, FileVideo],
  [/\.(mp3|wav|ogg|m4a|aac|flac|opus)$/i, FileAudio],
  [/\.(csv|xlsx?)$/i, FileSpreadsheet],
  [/\.(mdx?|txt|pdf|docx?|pptx?)$/i, FileText],
  [/\.(ts|tsx|js|jsx|mjs|cjs|css|scss|json|py|rs|go|java|kt|swift|c|h|cpp|cs|rb|php|sh|ps1|sql|vue|svelte|ya?ml|toml|ipynb)$/i, FileCode],
] as const;

export function FileIcon({ path, size }: { path: string; size: number }) {
  const Icon = ICONS.find(([pattern]) => pattern.test(path))?.[1] ?? File;
  return <Icon size={size} strokeWidth={1.6} className="shrink-0" />;
}

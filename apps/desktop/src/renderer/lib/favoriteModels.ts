import { useSyncExternalStore } from 'react';
import { isSameModel, PROVIDER_ORDER, type ProviderId } from '@kumpanya/protocol';

const KEY = 'kumpanya.favoriteModels';

export interface FavoriteModel {
  provider: ProviderId;
  model: string;
}

function read(): readonly FavoriteModel[] {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(saved)) return [];
    const valid: FavoriteModel[] = saved.filter(
      (f) => PROVIDER_ORDER.includes(f?.provider) && typeof f.model === 'string',
    );
    // Two levels of one model used to be two favorites.
    return valid.filter(
      (f, i) => valid.findIndex((o) => o.provider === f.provider && isSameModel(f.provider, o.model, f.model)) === i,
    );
  } catch {
    return [];
  }
}

let favorites = read();
const listeners = new Set<() => void>();

export function toggleFavorite(provider: ProviderId, model: string): void {
  const rest = favorites.filter((f) => f.provider !== provider || !isSameModel(provider, f.model, model));
  favorites = rest.length < favorites.length ? rest : [...favorites, { provider, model }];
  window.localStorage.setItem(KEY, JSON.stringify(favorites));
  for (const listener of listeners) listener();
}

/** Models with a star, in the order they got it. */
export function useFavoriteModels(): readonly FavoriteModel[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => favorites,
  );
}

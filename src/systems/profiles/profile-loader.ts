import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseProfile, type SystemProfile } from './profile.js';

/** Perfis que vêm com o bot, copiados para `dist` no build. */
export const BUNDLED_PROFILES_DIR = fileURLToPath(new URL('./bundled/', import.meta.url));

/** Lê os `*.json` de uma pasta; um perfil inválido impede o bot de iniciar, com o motivo. */
export function loadProfilesFrom(dir: string): SystemProfile[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => {
      const file = join(dir, name);
      let raw: unknown;
      try {
        raw = JSON.parse(readFileSync(file, 'utf8'));
      } catch (error) {
        throw new Error(`Perfil ilegível em ${file}: ${String(error)}`, { cause: error });
      }
      return parseProfile(raw, file);
    });
}

/**
 * Perfis por `systemId`: os do bot e, por cima, os da pasta `PROFILES_DIR`, para o mestre
 * ajustar um perfil ou incluir um sistema sem gerar outra imagem.
 */
export function loadProfiles(extraDir?: string): Map<string, SystemProfile> {
  const profiles = new Map<string, SystemProfile>();
  for (const dir of [BUNDLED_PROFILES_DIR, ...(extraDir ? [extraDir] : [])]) {
    for (const profile of loadProfilesFrom(dir)) profiles.set(profile.systemId, profile);
  }
  return profiles;
}

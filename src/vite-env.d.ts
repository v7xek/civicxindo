/// <reference types="vite/client" />
declare const __BUILD_DATE__: string;
interface ImportMetaEnv {
  /** PostgREST / Supabase REST endpoint, e.g. http://localhost:3001 or https://xyz.supabase.co/rest/v1 */
  readonly VITE_DB_URL?: string;
  /** Supabase anon (public) key; not needed for the local stack. */
  readonly VITE_DB_KEY?: string;
}

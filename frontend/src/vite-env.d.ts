/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Address of the Express API. Unset: http://localhost:8080. Empty: the same address as the page. */
  readonly VITE_API_URL?: string;
}

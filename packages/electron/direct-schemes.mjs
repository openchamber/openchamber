import { DIRECT_ASSET_SCHEME_PRIVILEGES } from './direct-asset-scheme.mjs';
import { DIRECT_DOCUMENT_SCHEME_PRIVILEGES } from './direct-document-scheme.mjs';

export const DIRECT_SCHEME_PRIVILEGES = Object.freeze([
  DIRECT_ASSET_SCHEME_PRIVILEGES,
  DIRECT_DOCUMENT_SCHEME_PRIVILEGES,
]);

export const registerPrivilegedSchemes = (protocol, uiSchemePrivileges) => {
  protocol.registerSchemesAsPrivileged([uiSchemePrivileges, ...DIRECT_SCHEME_PRIVILEGES]);
};

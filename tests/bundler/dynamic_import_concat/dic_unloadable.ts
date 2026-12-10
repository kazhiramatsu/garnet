// @ts-nocheck
// a module only import() reaches, whose static import names no file: loading it fails, and nothing of it runs
import "./dic_missing_file";
globalThis.unloadableRan = true;

export namespace Legacy {
  export const value = 1;
}

// (an alias in a module's own code is another name of the binding: `namespaces/import_alias.ts`; an exported one is refused)
export import Alias = Legacy;
console.log(Alias.value);

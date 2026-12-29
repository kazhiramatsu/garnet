export const log: string[] = [];
export function note(what: string): void { log.push(what); console.log(what); }

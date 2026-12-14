// Repeated declarations, including a namespace with a value and a type,
// must resolve to the merged symbol from every declaration site.
interface RecordView<T> {
  left: T;
}
interface RecordView<T> {
  right: T;
}
declare namespace Catalog {
  interface Entry extends RecordView<string> {
    code: number;
  }
  function read(): Entry;
}
declare namespace Catalog {
  interface Entry {
    label: string;
  }
}
class Store {
  read(): Catalog.Entry {
    return Catalog.read();
  }
}
namespace Store {
  export function pair<T>(left: T, right: T): RecordView<T> {
    return { left, right };
  }
}
const entry = new Store().read();
const both: string = Store.pair(entry.left, entry.right).right + entry.label;
const wrong: string = entry.code;
const missing: Catalog.Entry = { left: "", right: "", code: 1 };

// Leave the pending promise, suspended frames and queued requests unreachable.
let started = 0;
async function suspend(p: Promise<number>): Promise<void> {
  try {
    try {
      try { started++; }
      finally {
        try { started++; }
        finally {
          try { started++; }
          finally { await p; }
        }
      }
    } finally { console.log("resumed inner"); }
  } finally { console.log("resumed outer"); }
}

async function* stream(p: Promise<number>): AsyncGenerator<number> {
  yield await p;
}

function drop(many: boolean): void {
  const pending = new Promise<number>(() => {});
  suspend(pending);
  if (many) {
    for (let i = 0; i < 10; i++) suspend(pending);
    const iter = stream(pending);
    iter.next();
    iter.next();
    iter.return(1);
  }
}

for (let i = 0; i < 64; i++) drop(i % 8 === 0);
console.log(started); // 432

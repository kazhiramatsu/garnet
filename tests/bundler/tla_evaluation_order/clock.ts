let n = 0;
const tick = (): void => { if (n++ < 8) { console.log("tick", n); Promise.resolve().then(tick); } };
tick();
export {};

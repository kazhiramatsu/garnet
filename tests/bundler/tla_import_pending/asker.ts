import("./slow").then((ns) => console.log("slow is", ns.slow));
import("./lazy").then((ns) => console.log("lazy is", ns.lazy));
console.log("asker");
export {};

#!/usr/bin/env python3
# gen09.py <dir> <N props per interface> <D loop depth> [variant]: writes <dir>/a.ts, <dir>/decl.d.ts, <dir>/tsconfig.json
# A walk whose memo-answered frame would have reset the checker's instantiation count (checkExpressionEx of an
# assignment's right side): the instantiations before it (narrowing by a type predicate, A) and after it (the
# argument's assignability, B) add up in one window with the memo, and are counted apart without it.
# The declarations are in a .d.ts under skipLibCheck, so their property types are resolved only where the function needs them.
import sys, os
d=sys.argv[1]; N=int(sys.argv[2]); D=int(sys.argv[3]); variant=sys.argv[4] if len(sys.argv)>4 else 'full'
s=[]
s.append('export function f(s0: Small, s1: Small, c1: boolean) {')
s.append('  let x: Small | undefined = undefined;')
s.append('  if (c1) {')
s.append('    x = s1;')
s.append('    if (!isBig1(x)) return;')
s.append('  } else {')
if variant=='full':
    s.append('    x = void 0;')
    s.append('    x;')
    s.append('    x;')
s.append('  }')
if variant!='nob': s.append('  consume(x);')
else: s.append('  x;')
s.append('}')
open(os.path.join(d,'a.ts'),'w').write('\n'.join(s)+'\n')
s=[]
s.append('declare function isBig1(v: unknown): v is Big1;')
s.append('declare function consume(v: Big2 | undefined): void;')
s.append('type Loop<N extends number, T, I extends 0[] = []> = I["length"] extends N ? T : Loop<N, T, [...I, 0]>;')
s.append('type ND = %d;'%D)
for i in range(2*N): s.append('interface K%d { k%d: string }'%(i,i))
s.append('interface Small {')
for i in range(N): s.append('  p%d: K%d;'%(i,i))
for i in range(N): s.append('  q%d: K%d;'%(i,N+i))
s.append('}')
s.append('interface Big1 {')
for i in range(N): s.append('  p%d: Loop<ND, K%d>;'%(i,i))
s.append('}')
s.append('interface Big2 {')
for i in range(N): s.append('  q%d: Loop<ND, K%d>;'%(i,N+i))
s.append('}')
open(os.path.join(d,'decl.d.ts'),'w').write('\n'.join(s)+'\n')
open(os.path.join(d,'tsconfig.json'),'w').write('{ "compilerOptions": { "strict": true, "target": "es2022", "module": "esnext", "noEmit": true, "skipLibCheck": true }, "files": ["a.ts", "decl.d.ts"] }\n')

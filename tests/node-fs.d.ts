// Minimal typing for the Node APIs the tests use (the repo has no @types/node).
declare module 'node:fs' {
  export function existsSync(path: URL | string): boolean;
  export function readFileSync(path: URL | string, enc: 'utf8'): string;
  export function writeFileSync(path: URL | string, data: string): void;
  export function readdirSync(path: string): string[];
  export function statSync(path: string): { isDirectory(): boolean };
}
declare const process: { env: Record<string, string | undefined> };

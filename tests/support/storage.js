// A stand-in for the browser's sessionStorage.
export function createStorage() {
  const saved = new Map()
  return {
    getItem: (name) => saved.get(name) ?? null,
    setItem: (name, value) => saved.set(name, value),
    removeItem: (name) => saved.delete(name),
  }
}

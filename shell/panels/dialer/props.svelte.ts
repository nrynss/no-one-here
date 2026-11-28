/** Test helper: props object whose fields are reactive, so tests can change a prop after mount. */
export function reactiveProps<T extends object>(init: T): T {
  const p = $state(init);
  return p;
}

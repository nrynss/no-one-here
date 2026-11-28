import type { Contact } from './types';

/** Test helper: a reactive contacts prop so a test can flip presence after mount. */
export function reactiveContacts(initial: Contact[]) {
  const list = $state(initial);
  return {
    list,
    props: {
      get contacts() {
        return list;
      },
    },
  };
}

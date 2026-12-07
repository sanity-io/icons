declare const TOMBSTONE: unique symbol

// No value can have this type, and it fits nowhere a component, React node or function is
// expected, so any use of a tombstoned export fails type checking. TypeScript prints the alias
// with its argument in those errors, which is how `Message` reaches the user.
export type Tombstone<Message extends string> = {readonly [TOMBSTONE]: Message}

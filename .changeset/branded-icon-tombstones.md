---
'@sanity/icons': patch
---

Using an icon that moved from the root entry to its own subpath, like `icon: CalendarIcon` with `CalendarIcon` imported from `@sanity/icons`, now fails type checking with an error that names the subpath to import it from (`@sanity/icons/Calendar`). Before, these names were typed `never`, so most uses passed type checking and only failed later, when the bundler reported a missing export.

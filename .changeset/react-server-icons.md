---
'@sanity/icons': minor
---

Add a `react-server` export condition. In React Server Components, icons and `<Icon>` are now plain function components instead of `forwardRef` components, since there are no refs on the server. Client components, server-side rendering and React 18 keep getting the same `forwardRef` components as before.

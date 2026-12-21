// Standard CSS and CSS Module declarations matching expo/types/global.d.ts
// so type-checking passes even before `expo start` generates the gitignored expo-env.d.ts.

declare module '*.module.css' {
  export const unstable_styles: { readonly [key: string]: object };

  const classes: { readonly [key: string]: string };
  export default classes;
}

declare module '*.css';

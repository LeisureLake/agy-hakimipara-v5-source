declare module 'js-yaml' {
  const yaml: {
    JSON_SCHEMA: unknown;
    DEFAULT_SCHEMA: unknown;
    load(text: string, options?: { schema: unknown }): unknown;
  };
  export default yaml;
}

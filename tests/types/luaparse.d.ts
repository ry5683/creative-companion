declare module "luaparse" {
  const luaparse: { parse(code: string, options?: { luaVersion?: "5.1" | "5.2" | "5.3" | "LuaJIT" }): unknown };
  export default luaparse;
}

// @vitest-environment node
import { it, expect } from "vitest";
import ts from "typescript";
import path from "node:path";
import {
  renderContentFile,
  contentComponentName,
} from "@/lib/blog-render/renderer";
import { renderPageFile, renderLayoutFile } from "@/lib/blog-render/templates";
import { BLOG_LOCALES } from "@/lib/blog/article-validation";
import { blogTranslations } from "../fixtures/blog-article";

it("typechecks all generated Next16 page, metadata and locale components with real project dependencies", () => {
  const root = process.cwd(),
    folder = path.join(
      root,
      "qa-output/virtual-blog/app/[locale]/blog/recipient-check-guide",
    );
  const translations = blogTranslations();
  const files = [
    {
      name: path.join(folder, "page.tsx"),
      content: renderPageFile(translations, "BlogArticlePage"),
    },
    {
      name: path.join(folder, "layout.tsx"),
      content: renderLayoutFile(translations),
    },
    ...BLOG_LOCALES.map((loc) => ({
      name: path.join(folder, `content/${loc}.tsx`),
      content: renderContentFile(translations[loc], contentComponentName(loc)),
    })),
  ];
  const norm = (f: string) => path.resolve(f).replace(/\\/g, "/").toLowerCase();
  const virtual = new Map(files.map((f) => [norm(f.name), f.content])),
    directories = new Set<string>();
  for (const file of files)
    for (
      let dir = path.dirname(file.name);
      dir.startsWith(root);
      dir = path.dirname(dir)
    )
      directories.add(norm(dir));
  const config = ts.readConfigFile(
    path.join(root, "tsconfig.json"),
    ts.sys.readFile,
  );
  const options = ts.parseJsonConfigFileContent(
    config.config,
    ts.sys,
    root,
  ).options;
  options.incremental = false;
  options.noEmit = true;
  const host = ts.createCompilerHost(options),
    source = host.getSourceFile.bind(host),
    exists = host.fileExists.bind(host),
    directory = host.directoryExists!.bind(host),
    read = host.readFile.bind(host);
  host.getSourceFile = (f, v, e, c) =>
    virtual.has(norm(f))
      ? ts.createSourceFile(f, virtual.get(norm(f))!, v, true)
      : source(f, v, e, c);
  host.fileExists = (f) => virtual.has(norm(f)) || exists(f);
  host.readFile = (f) => virtual.get(norm(f)) ?? read(f);
  host.directoryExists = (f) => directories.has(norm(f)) || directory(f);
  const program = ts.createProgram(
    files.map((f) => f.name),
    options,
    host,
  );
  const errors = ts
    .getPreEmitDiagnostics(program)
    .map(
      (d) =>
        `${d.file?.fileName}: ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`,
    );
  expect(errors).toEqual([]);
}, 30000);

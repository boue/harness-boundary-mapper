import { Node, type CallExpression, type SourceFile } from "ts-morph";
import { staticString } from "./ast.js";

export interface ApiBinding {
  module: string;
  exportName: string;
}

export interface AxiosInstanceBinding {
  baseURL?: string;
  dynamicBaseURL: boolean;
}

function canonicalModule(specifier: string): string {
  return specifier.startsWith("node:") ? specifier.slice(5) : specifier;
}

export class FileBindings {
  private readonly imports = new Map<string, ApiBinding>();
  private readonly axiosInstances = new Map<string, AxiosInstanceBinding>();

  constructor(private readonly sourceFile: SourceFile) {
    this.indexImports();
    this.indexAxiosInstances();
  }

  resolveCall(call: CallExpression): ApiBinding | undefined {
    const expression = call.getExpression();
    if (Node.isIdentifier(expression)) return this.imports.get(expression.getText());
    if (!Node.isPropertyAccessExpression(expression)) return undefined;

    const object = expression.getExpression();
    if (Node.isPropertyAccessExpression(object) && object.getName() === "promises") {
      const root = object.getExpression();
      if (Node.isIdentifier(root)) {
        const binding = this.imports.get(root.getText());
        if (binding?.module === "fs") return { module: "fs", exportName: expression.getName() };
      }
    }
    if (!Node.isIdentifier(object)) return undefined;
    const binding = this.imports.get(object.getText());
    if (!binding || (binding.exportName !== "*" && binding.exportName !== "default")) return undefined;
    return { module: binding.module, exportName: expression.getName() };
  }

  axiosInstance(call: CallExpression): { method: string; binding: AxiosInstanceBinding } | undefined {
    const expression = call.getExpression();
    if (!Node.isPropertyAccessExpression(expression)) return undefined;
    const object = expression.getExpression();
    if (!Node.isIdentifier(object)) return undefined;
    const binding = this.axiosInstances.get(object.getText());
    return binding ? { method: expression.getName(), binding } : undefined;
  }

  hasImport(localName: string): boolean {
    return this.imports.has(localName);
  }

  canUseGlobal(call: CallExpression, name: string): boolean {
    const expression = call.getExpression();
    if (!Node.isIdentifier(expression) || expression.getText() !== name || this.hasImport(name)) return false;
    const declarations = expression.getSymbol()?.getDeclarations() ?? [];
    return !declarations.some((declaration) => declaration.getSourceFile() === this.sourceFile);
  }

  private bind(localName: string, module: string, exportName: string): void {
    this.imports.set(localName, { module: canonicalModule(module), exportName });
  }

  private indexImports(): void {
    for (const declaration of this.sourceFile.getImportDeclarations()) {
      const module = declaration.getModuleSpecifierValue();
      const defaultImport = declaration.getDefaultImport();
      if (defaultImport) this.bind(defaultImport.getText(), module, "default");
      const namespaceImport = declaration.getNamespaceImport();
      if (namespaceImport) this.bind(namespaceImport.getText(), module, "*");
      for (const named of declaration.getNamedImports()) {
        this.bind(named.getAliasNode()?.getText() ?? named.getName(), module, named.getName());
      }
    }

    for (const declaration of this.sourceFile.getVariableDeclarations()) {
      const initializer = declaration.getInitializer();
      if (!initializer || !Node.isCallExpression(initializer)) continue;
      const expression = initializer.getExpression();
      if (!Node.isIdentifier(expression) || expression.getText() !== "require") continue;
      const argument = initializer.getArguments()[0];
      const module = argument && Node.isExpression(argument) ? staticString(argument) : undefined;
      if (!module) continue;

      const name = declaration.getNameNode();
      if (Node.isIdentifier(name)) {
        this.bind(name.getText(), module, "*");
        continue;
      }
      if (!Node.isObjectBindingPattern(name)) continue;
      for (const element of name.getElements()) {
        const property = element.getPropertyNameNode()?.getText() ?? element.getName();
        this.bind(element.getName(), module, property);
      }
    }
  }

  private indexAxiosInstances(): void {
    for (const declaration of this.sourceFile.getVariableDeclarations()) {
      const initializer = declaration.getInitializer();
      if (!initializer || !Node.isCallExpression(initializer)) continue;
      const api = this.resolveCall(initializer);
      if (api?.module !== "axios" || api.exportName !== "create") continue;

      const config = initializer.getArguments()[0];
      let baseURL: string | undefined;
      let dynamicBaseURL = false;
      if (config && Node.isObjectLiteralExpression(config)) {
        const property = config.getProperty("baseURL");
        if (property && Node.isPropertyAssignment(property)) {
          const value = property.getInitializer();
          baseURL = value && Node.isExpression(value) ? staticString(value) : undefined;
          dynamicBaseURL = baseURL === undefined;
        }
      }
      this.axiosInstances.set(declaration.getName(), { baseURL, dynamicBaseURL });
    }
  }
}

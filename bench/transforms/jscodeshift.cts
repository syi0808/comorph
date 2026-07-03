"use strict";

module.exports = function transform(file, api) {
  const j = api.jscodeshift;
  const root = j(file.source);
  const defineConfigNames = new Set();

  root.find(j.ImportDeclaration, { source: { value: "vite" } }).forEach(({ node }) => {
    for (const specifier of node.specifiers ?? []) {
      if (
        specifier.type === "ImportSpecifier" &&
        propertyName(specifier.imported) === "defineConfig"
      ) {
        defineConfigNames.add(specifier.local?.name ?? "defineConfig");
      }
    }
  });

  root
    .find(j.CallExpression)
    .filter(
      ({ node }) => node.callee.type === "Identifier" && defineConfigNames.has(node.callee.name),
    )
    .forEach(({ node }) => {
      const config = node.arguments[0];
      if (!config || config.type !== "ObjectExpression") return;
      if (findProperty(config.properties, "helloWorld")) return;

      const helloIndex = findPropertyIndex(config.properties, "hello");
      if (helloIndex === -1) return;

      const hello = config.properties[helloIndex];
      if (!isObjectProperty(hello) || hello.value.type !== "ObjectExpression") {
        return;
      }

      const worldIndex = findPropertyIndex(hello.value.properties, "world");
      if (worldIndex === -1) return;

      const [world] = hello.value.properties.splice(worldIndex, 1);
      if (!isObjectProperty(world)) return;

      if (hello.value.properties.length === 0) {
        config.properties.splice(helloIndex, 1);
      }
      config.properties.push(j.property("init", j.identifier("helloWorld"), world.value));
    });

  return root.toSource();
};

function findProperty(properties, name) {
  return findPropertyIndex(properties, name) !== -1;
}

function findPropertyIndex(properties, name) {
  return properties.findIndex(
    (property) => isObjectProperty(property) && propertyName(property.key) === name,
  );
}

function isObjectProperty(node) {
  return node?.type === "Property" || node?.type === "ObjectProperty";
}

function propertyName(node) {
  if (node?.type === "Identifier") return node.name;
  if (node?.type === "Literal" || node?.type === "StringLiteral") {
    return node.value;
  }
  return undefined;
}

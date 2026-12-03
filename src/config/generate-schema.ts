import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import { routesFileSchema } from "./schema.js";

async function main() {
  const jsonSchema = z.toJSONSchema(routesFileSchema, {
    target: "draft-2020-12",
  });

  const outputPath = resolve(process.cwd(), "routes.schema.json");
  await writeFile(outputPath, `${JSON.stringify(jsonSchema, null, 2)}\n`, "utf8");
  console.log(`Generated ${outputPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

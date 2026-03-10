import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

interface TestResult {
  configName: string;
  isPink: boolean;
  isActive: boolean;
  error?: string;
}

const sleep = (ms: number) => new Promise(res => setTimeout(res, ms));

interface BrowserEvalResponse {
  content: { text: string }[];
}

class McpExtensionValidator {
  private client!: Client;
  private transport!: StdioClientTransport;

  constructor(
    private readonly configName: string,
    private readonly configPath: string
  ) {}

  async run(): Promise<TestResult> {
    console.log(`\n>>> Testing [${this.configName}]...`);

    try {
      await this.setup();

      const isPink = await this.checkBackgroundColor();
      const isActive = await this.checkPageTitle();

      await this.takeScreenshot();

      return { configName: this.configName, isPink, isActive };
    } catch (err: unknown) {
      return {
        configName: this.configName,
        isPink: false,
        isActive: false,
        error: err instanceof Error ? err.message : String(err)
      };
    } finally {
      await this.teardown();
    }
  }

  private async setup() {
    this.transport = new StdioClientTransport({
      command: "npx",
      args: ["-y", "@playwright/mcp", "--config", this.configPath],
      // We pass process.env to inherit DISPLAY, and the transport 
      // naturally uses the script's CWD where our ./extension folder is!
      env: { ...process.env }
    });

    this.client = new Client(
      { name: "Validator", version: "1.0.0" },
      { capabilities: {} }
    );

    await this.client.connect(this.transport);

    await sleep(5000);

    await this.client.callTool({
      name: "browser_navigate",
      arguments: { url: "https://example.com" }
    });

    await sleep(5000);
  }

  private async evalJs<T = string>(fn: string): Promise<T> {
    const result = await this.client.callTool({
      name: "browser_evaluate",
      arguments: { function: fn }
    });

    const text = (result as BrowserEvalResponse).content?.[0]?.text;
    return text as T;
  }

  private async checkBackgroundColor(): Promise<boolean> {
    const bg = await this.evalJs<string>(
      "() => getComputedStyle(document.body).backgroundColor"
    );
    return bg.includes("rgb(255, 192, 203)");
  }

  private async checkPageTitle(): Promise<boolean> {
    const title = await this.evalJs<string>("() => document.title");
    return title.includes("PINK_EXT_ACTIVE");
  }

  private async takeScreenshot() {
    await this.client.callTool({
      name: "browser_take_screenshot",
      arguments: {
        filename: path.resolve(__dirname, `result_${this.configName}.png`),
        type: "png"
      }
    });
  }

  private async teardown() {
    try {
      await this.client.callTool({ name: "browser_close", arguments: {} });
    } catch (e) {}
    // @ts-ignore
    this.transport?.process?.kill();
  }
}

async function main() {
  const testSuite = [
    { name: "ADVANCED_CONFIG", path: path.resolve(__dirname, "configs", "working.json") },
    { name: "PAVEL_SUGGESTION", path: path.resolve(__dirname, "configs", "pavel.json") }
  ];

  const summary: TestResult[] = [];

  for (const test of testSuite) {
    const validator = new McpExtensionValidator(test.name, test.path);
    summary.push(await validator.run());
    await sleep(2000);
  }

  console.log("\n" + "=".repeat(40));
  console.log("📊 MCP EXTENSION TEST SUMMARY (RELATIVE PATHS)");
  console.log("=".repeat(40));

  for (const res of summary) {
    const status = res.isPink && res.isActive ? "✅ PASS" : "❌ FAIL";
    console.log(`${res.configName.padEnd(20)} | ${status}`);
    if (res.error) console.log(`  └─ Error: ${res.error}`);
    console.log(`  └─ Background Pink: ${res.isPink ? "✔" : "✘"}`);
    console.log(`  └─ Title Active:    ${res.isActive ? "✔" : "✘"}`);
  }

  console.log("=".repeat(40));
}

await main();
process.exit(0);

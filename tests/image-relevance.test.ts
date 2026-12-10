import test from "node:test";
import assert from "node:assert/strict";
import type { WebImage } from "../src/types/research.ts";
import {
  buildImageQuery,
  extractTopicTerms,
  rankImages,
  relevanceScore,
  safeImageUrl,
} from "../src/lib/sism/image-search.ts";

function image(title: string, url: string, pageUrl: string): WebImage {
  return { id: "x", url, title, source: new URL(pageUrl).hostname, pageUrl };
}

test("builds a process diagram query for a photosynthesis question", () => {
  const terms = extractTopicTerms("Explain the process of photosynthesis in simple terms.");
  assert.ok(terms.includes("photosynthesis"));
  const query = buildImageQuery("Explain the process of photosynthesis in simple terms.", terms);
  assert.match(query, /photosynthesis/i);
  assert.match(query, /process diagram steps/i);
});

test("builds a lifecycle/basics/algorithms query for machine learning", () => {
  const terms = extractTopicTerms("What is machine learning?");
  assert.deepEqual(terms, ["machine", "learning"]);
  const query = buildImageQuery("What is machine learning?", terms);
  assert.match(query, /machine learning/i);
  assert.match(query, /lifecycle basics data science algorithms/i);
});

test("rejects logos and unrelated images while keeping a relevant diagram", () => {
  const terms = ["photosynthesis", "process"];
  const candidates = [
    image("Brand logo", "https://cdn.example.com/logo.png", "https://example.com/"),
    image("Stock photo of a beach", "https://cdn.example.com/beach.jpg", "https://stock.example.com/"),
    image(
      "The process of photosynthesis",
      "https://upload.wikimedia.org/photosynthesis_process_diagram.png",
      "https://en.wikipedia.org/wiki/Photosynthesis"
    ),
  ];

  assert.ok(relevanceScore(candidates[0], terms) < 0, "logo must be rejected");
  assert.equal(relevanceScore(candidates[1], terms), -1, "unrelated photo must be rejected");

  const ranked = rankImages(candidates, terms);
  assert.equal(ranked.length, 1);
  assert.match(ranked[0].title, /photosynthesis/i);
  assert.equal(ranked[0].source, "en.wikipedia.org");
});

test("rejects author avatars and duplicate pages", () => {
  const terms = ["machine", "learning"];
  const candidates = [
    image(
      "Data Science Machine Learning Guide",
      "https://cdn.example.com/Data-Science-Machine-Learning.png",
      "https://www.educba.com/data-science-machine-learning"
    ),
    image(
      "Priya Pedamkar",
      "https://cdn.example.com/Priya-Pedamkar-150x150.png",
      "https://www.educba.com/data-science-machine-learning"
    ),
  ];
  assert.ok(relevanceScore(candidates[1], terms) < 0, "150x150 avatar must be rejected");
  const ogCard = image(
    "How machine learning algorithms optimize pattern recognition",
    "https://ayeto.ai/static/og-card.png",
    "https://ayeto.ai/model-comparison/machine-learning"
  );
  assert.ok(relevanceScore(ogCard, terms) < 0, "Open Graph card must be rejected");

  const ranked = rankImages(candidates, terms);
  assert.equal(ranked.length, 1);
  assert.match(ranked[0].title, /Machine Learning/i);
});

test("rejects an arrow or logo asset linked from a relevant article", () => {
  const terms = ["photosynthesis", "process"];
  const arrow = image(
    "Photosynthesis Process Steps and Diagram Explained",
    "https://seo-fe.vedantu.com/cdn/images/seo-templates/left-arrow.svg",
    "https://vedantu.com/biology/photosynthesis"
  );
  assert.ok(relevanceScore(arrow, terms) < 0, "arrow asset must be rejected");

  const diagram = image(
    "Photosynthesis process diagram",
    "https://upload.wikimedia.org/thumb/Photosynthesis_process.svg/900px-Photosynthesis_process.svg.png",
    "https://commons.wikimedia.org/wiki/File:Photosynthesis_process.svg"
  );
  assert.ok(relevanceScore(diagram, terms) > 0);
  assert.equal(rankImages([arrow, diagram], terms)[0].url, diagram.url);
});

test("shapes queries by the requested visual representation", () => {
  assert.match(buildImageQuery("what is AI", ["ai"], "illustration"), /illustration explained concept/i);
  assert.match(buildImageQuery("compare RTX 5090", ["rtx", "5090"], "product"), /product official model photo/i);
  assert.match(buildImageQuery("show emissions data", ["emissions", "data"], "chart"), /chart graph data/i);
});

test("prefers the requested visual kind and an authoritative source", () => {
  const terms = ["neural", "networks"];
  const candidates = [
    image("Neural network stock photo", "https://cdn.example/photo.jpg", "https://stock.example/photo"),
    image(
      "Neural network architecture diagram",
      "https://upload.wikimedia.org/neural_network_diagram.png",
      "https://en.wikipedia.org/wiki/Neural_network"
    ),
  ];
  const ranked = rankImages(candidates, terms, [], "diagram");
  assert.match(ranked[0].title, /diagram/i);
});

test("rejects stale images when a fresher result exists", () => {
  const terms = ["rtx", "5090"];
  const stale = {
    ...image("RTX 5090 launch", "https://cdn.example/old.jpg", "https://example.com/old"),
    publishedDate: "2010-01-01",
  };
  const fresh = {
    ...image("RTX 5090 official", "https://cdn.example/new.jpg", "https://nvidia.com/gpu"),
    publishedDate: "2025-01-01",
  };
  const ranked = rankImages([stale, fresh], terms, [["rtx", "5090"]], "product");
  assert.match(ranked[0].title, /official/i);
});

test("never shows an image with no topic overlap", () => {
  const ranked = rankImages(
    [image("Random dashboard", "https://x.com/dash.png", "https://x.com/")],
    ["mitochondria", "atp"]
  );
  assert.equal(ranked.length, 0);
});

test("multi-topic comparison keeps one relevant image per subject", () => {
  const candidates = [
    image("Mitosis cell division stages", "https://upload.wikimedia.org/mitosis.png", "https://en.wikipedia.org/wiki/Mitosis"),
    image("Meiosis cell division phases", "https://upload.wikimedia.org/meiosis.png", "https://en.wikipedia.org/wiki/Meiosis"),
    image("Cell division explained", "https://cdn.example.com/cell.png", "https://example.com/cell"),
  ];
  const ranked = rankImages(candidates, ["mitosis", "meiosis"], [["mitosis"], ["meiosis"]]);
  assert.equal(ranked.length, 2);
  assert.match(ranked[0].title, /mitosis/i);
  assert.match(ranked[1].title, /meiosis/i);
});

test("exact subject is never substituted by a loosely associated image", () => {
  const candidates = [
    image("Electric car charging on the highway", "https://cdn.example.com/ev.jpg", "https://example.com/ev"),
    image("Tesla Cybertruck", "https://upload.wikimedia.org/tesla_cybertruck.png", "https://en.wikipedia.org/wiki/Tesla_Cybertruck"),
  ];
  const ranked = rankImages(candidates, ["tesla", "cybertruck"], [["tesla", "cybertruck"]], "product");
  assert.equal(ranked.length, 1);
  assert.match(ranked[0].title, /tesla/i);
});

test("returns fewer images when no candidates survive relevance", () => {
  const ranked = rankImages(
    [image("Cooking pasta recipe", "https://cdn.example.com/pasta.jpg", "https://cooking.example/")],
    ["photosynthesis"]
  );
  assert.equal(ranked.length, 0);
});

test("image query is built from the exact subject before the visual suffix", () => {
  const query = buildImageQuery("What is the Tesla Cybertruck?", ["tesla", "cybertruck"], "product", "tesla cybertruck");
  assert.match(query, /tesla cybertruck/i);
  assert.match(query, /product official model photo/i);
});

test("queries include the requested relationship as well as the exact visual subject", () => {
  const query = buildImageQuery(
    "Explain how the heart pumps blood through the body",
    ["heart", "pumps", "blood", "body"],
    "diagram",
    "heart"
  );
  assert.match(query, /heart pumps blood/i);
  assert.match(query, /diagram/i);
});

test("rejects unsafe URLs, tiny assets and duplicate image files", () => {
  assert.equal(safeImageUrl("javascript:alert(1)"), null);
  assert.equal(safeImageUrl("ftp://example.com/image.png"), null);
  assert.equal(safeImageUrl("https://user:pass@example.com/image.png"), null);
  assert.equal(safeImageUrl("http://localhost/image.png"), null);
  assert.equal(safeImageUrl("http://192.168.1.5/image.png"), null);
  assert.equal(safeImageUrl("https://cdn.example.com/image.png") !== null, true);

  const tiny = {
    ...image("Photosynthesis process diagram", "https://cdn.example.com/photosynthesis.png", "https://example.com/diagram"),
    width: 120,
    height: 120,
  };
  assert.ok(relevanceScore(tiny, ["photosynthesis", "process"]) < 0);
  const duplicateA = image("Photosynthesis process diagram", "https://cdn.example.com/photosynthesis.png?size=900", "https://example.com/a");
  const duplicateB = image("Photosynthesis process diagram", "https://cdn.example.com/photosynthesis.png?size=600", "https://example.com/b");
  assert.equal(rankImages([duplicateA, duplicateB], ["photosynthesis", "process"]).length, 1);
});

test("builds a distinct screenshot query and does not treat screenshots as generic low-quality assets", () => {
  assert.match(buildImageQuery("Show a screenshot of the Comega dashboard", ["comega", "dashboard"], "screenshot"), /screenshot/i);
  const screenshot = image("Comega dashboard screenshot", "https://cdn.example.com/comega-dashboard-screenshot.png", "https://example.com/dashboard");
  assert.ok(relevanceScore(screenshot, ["comega", "dashboard"], "screenshot") > 0);
});

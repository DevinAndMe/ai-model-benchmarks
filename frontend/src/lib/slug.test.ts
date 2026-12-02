import { test } from "node:test";
import assert from "node:assert/strict";
import { slugify, uniqueSlug } from "./slug";

test("slugify lowercases and joins words with single hyphens", () => {
  assert.equal(slugify("Hello, World!"), "hello-world");
  assert.equal(slugify("  Umbrella in High Wind (v2) "), "umbrella-in-high-wind-v2");
  assert.equal(slugify("already-a-slug"), "already-a-slug");
});

test("a title of only punctuation slugifies to nothing", () => {
  assert.equal(slugify("!!! ???"), "");
});

test("uniqueSlug returns the base when it is free", async () => {
  assert.equal(await uniqueSlug("umbrella", async () => false), "umbrella");
});

test("uniqueSlug counts up from -2 past taken slugs", async () => {
  const taken = new Set(["umbrella", "umbrella-2"]);
  assert.equal(await uniqueSlug("umbrella", async (s) => taken.has(s)), "umbrella-3");
});

test("an empty base falls back to untitled", async () => {
  assert.equal(await uniqueSlug("", async () => false), "untitled");
  const taken = new Set(["untitled"]);
  assert.equal(await uniqueSlug(slugify("???"), async (s) => taken.has(s)), "untitled-2");
});

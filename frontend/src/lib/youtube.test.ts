import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { formatTimestamp, parseTimestamp, parseYouTubeUrl, youtubeEmbedUrl, youtubeWatchUrl } from "./youtube";

describe("parseYouTubeUrl", () => {
  const id = "dQw4w9WgXcQ";

  test("every supported URL shape", () => {
    const cases: [string, { videoId: string; startSec: number | null }][] = [
      [`https://youtu.be/${id}?t=90`, { videoId: id, startSec: 90 }],
      [`https://www.youtube.com/watch?v=${id}&t=1m30s`, { videoId: id, startSec: 90 }],
      [`https://m.youtube.com/watch?v=${id}`, { videoId: id, startSec: null }],
      [`https://music.youtube.com/watch?v=${id}`, { videoId: id, startSec: null }],
      [`https://www.youtube.com/shorts/${id}`, { videoId: id, startSec: null }],
      [`https://www.youtube.com/embed/${id}?start=42`, { videoId: id, startSec: 42 }],
      [`https://www.youtube.com/v/${id}`, { videoId: id, startSec: null }],
      [`  https://youtu.be/${id}  `, { videoId: id, startSec: null }],
    ];
    for (const [url, expected] of cases) assert.deepEqual(parseYouTubeUrl(url), expected, url);
  });

  test("anything else is null", () => {
    for (const url of [
      "",
      "not a url",
      "https://vimeo.com/123456",
      "https://www.youtube.com/@somechannel",
      "https://www.youtube.com/watch",
      "https://youtu.be/",
    ]) {
      assert.equal(parseYouTubeUrl(url), null, url);
    }
  });
});

describe("timestamps", () => {
  test("parseTimestamp accepts seconds and h/m/s forms", () => {
    const cases: [string, number | null][] = [
      ["90", 90],
      ["90s", 90],
      ["2m", 120],
      ["1h", 3600],
      ["1h2m3s", 3723],
      ["abc", null],
      ["", null],
    ];
    for (const [input, expected] of cases) assert.equal(parseTimestamp(input), expected, input);
  });

  test("formatTimestamp", () => {
    assert.equal(formatTimestamp(0), "0:00");
    assert.equal(formatTimestamp(75), "1:15");
    assert.equal(formatTimestamp(3723), "1:02:03");
    assert.equal(formatTimestamp(-5), "0:00");
    assert.equal(formatTimestamp(Number.NaN), "0:00");
  });
});

describe("URL builders", () => {
  test("embed URL floors the times and always sets rel=0", () => {
    assert.equal(youtubeEmbedUrl("abc", 12.7, 30), "https://www.youtube.com/embed/abc?start=12&end=30&rel=0");
    assert.equal(youtubeEmbedUrl("abc"), "https://www.youtube.com/embed/abc?rel=0");
    assert.equal(youtubeEmbedUrl("abc", 0), "https://www.youtube.com/embed/abc?rel=0");
  });

  test("watch URL adds t only for a positive start", () => {
    assert.equal(youtubeWatchUrl("abc", 90.5), "https://www.youtube.com/watch?v=abc&t=90s");
    assert.equal(youtubeWatchUrl("abc", 0), "https://www.youtube.com/watch?v=abc");
  });
});

# keyword-search

[![CI](https://github.com/zhixiangli/keyword-search/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/zhixiangli/keyword-search/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Java 11+](https://img.shields.io/badge/java-11%2B-orange.svg)](pom.xml)

`keyword-search` is an Apache-2.0, zero-dependency Java implementation of a dense-table Aho-Corasick deterministic finite automaton (DFA) in **138 SLOC** ([`AhoCorasickAutomaton.java`](src/main/java/com/zhixiangli/keywordsearch/AhoCorasickAutomaton.java), 228 annotated lines), paired with a thread-safe case-folding wrapper ([`KeywordSearch.java`](src/main/java/com/zhixiangli/keywordsearch/KeywordSearch.java), 108 lines), a Mermaid [walkthrough](docs/walkthrough.md), a dependency-free browser trie stepper ([`web/`](web/)), and a reproducible benchmark harness ([`benchmarks/`](benchmarks/README.md)).

## Algorithm and Mode Comparison

Let `k` be the number of keywords, `L = sum(|pattern|)` their total length, `|Σ| = characterRange` (`256` default, valid `[1, 65536]`), and `|text|` the queried length in UTF-16 `char` code units:

| Mode | Build Time / Space | Query Time | Query Extra Space | Case Sensitivity | Concurrency |
| --- | --- | --- | --- | --- | --- |
| **`AhoCorasickAutomaton`** (dense DFA) | `O(L * \|Σ\|)` | `O(\|text\|)` (1 array lookup/`char`, no fail-link loop) | `O(1)` | Case-sensitive | Concurrent `contains(...)` after `build()` via `volatile` root |
| **`KeywordSearch`** (wrapper) | `O(L * \|Σ\|)` | `O(\|text\|)` | `O(\|text\|)` (case-insensitive `Locale.ROOT`) or `O(1)` (`caseSensitive=true`) | Configurable (`false` default) | Concurrent `contains(...)` + atomic keyword-set swap on `addAll(...)` |
| Naive `k × String.indexOf` baseline | `O(1)` | `O(k * \|text\|)` | `O(1)` | Case-sensitive | Stateless |

Dense `TrieNode[characterRange]` tables remove failure-link chasing during `contains(...)` at the cost of linear memory in `|Σ|` (~1 MB of `next` references per 1,000 nodes at `characterRange = 256` vs. ~262 MB at `65536`, assuming 4-byte compressed oops).

## Quick Start

**Requirements:** Java 11+ runtime (`--release 11`, major version `55`, zero runtime dependencies); JDK 17 or 21 to build and test via the bundled Maven Wrapper (`./mvnw`, Apache Maven `3.9.16`).

```bash
git clone https://github.com/zhixiangli/keyword-search.git
cd keyword-search
./mvnw --batch-mode test
```

### High-Level API (`KeywordSearch`)

```java
import com.zhixiangli.keywordsearch.KeywordSearch;

public class QuickStart {
    public static void main(String[] args) {
        // Case-insensitive by default (Locale.ROOT folding on keywords and text).
        KeywordSearch search = new KeywordSearch();
        search.addAll(new String[] {"a", "bc", "def"});
        System.out.println(search.contains("bef"));      // false
        System.out.println(search.contains("bobcome"));  // true
        System.out.println(search.contains("BOBCOME"));  // true
        System.out.println(search.contains(null));       // false

        KeywordSearch cs = new KeywordSearch(true);      // Case-sensitive, O(1) extra space
        cs.addAll(new String[] {"Java", "Rust"});
        System.out.println(cs.contains("Hello Java"));   // true
        System.out.println(cs.contains("hello java"));   // false
    }
}
```

Compile and run against `target/classes` (replace `:` with `;` on Windows):

```bash
javac -encoding UTF-8 -cp target/classes QuickStart.java && java -cp target/classes:. QuickStart
```

### Low-Level API (`AhoCorasickAutomaton`)

```java
import com.zhixiangli.keywordsearch.AhoCorasickAutomaton;

AhoCorasickAutomaton ac = new AhoCorasickAutomaton();
ac.init();
ac.add(new String[] {"he", "she", "hers", "his"});
ac.build();

ac.contains("ushers");  // true
ac.contains("a中文his"); // true (code units >= characterRange reset state to root without throwing)
```

### Standalone Example (`examples/MobileDetect.java`)

[`examples/MobileDetect.java`](examples/MobileDetect.java) illustrates a static `KeywordSearch` over a fixed legacy mobile User-Agent list (kept outside `src/main/java` so it stays out of the library JAR):

```bash
javac --release 11 -encoding UTF-8 -cp target/classes -d target/examples-classes examples/MobileDetect.java
java -cp target/classes:target/examples-classes MobileDetect
```

## How It Works and Interactive Tools

1. **Trie (`init`, `add`):** Each `TrieNode` holds a `TrieNode[characterRange]` array; `add(...)` validates all characters before mutating so rejected keywords leave no partial prefix nodes.
2. **Failure links + DFA completion (`build`, BFS):** Computes `child.fail = current.fail.next[i]`, folds terminal flags (`child.isEnd |= child.fail.isEnd`), prefills missing edges (`current.next[i] = current.fail.next[i]`), and publishes `builtRoot` via `volatile`.
3. **Single-pass scan (`contains`):** Checks `current.isEnd` upfront (so empty keyword `""` matches every non-null string), then executes one `current = current.next[c]` lookup per `char`, resetting to root when `c >= characterRange`.

- **Step-by-step diagrams:** [docs/walkthrough.md](docs/walkthrough.md) traces `{"a", "bc", "def"}`, `{"he", "she", "hers", "his"}`, and `{"abcd", "bc"}` with Mermaid diagrams.
- **Browser trie & failure-link stepper (`web/`):** Zero-dependency interactive visualizer (`node --test web/test/*.test.mjs` to test, `node web/scripts/build.mjs` to build `dist/`; manual deploy via [`.github/workflows/pages.yml`](.github/workflows/pages.yml), not currently hosted).
- **Benchmarks (`benchmarks/`):** Zero-dependency harness comparing DFA scan against `String.indexOf` across `10, 100, 1000` keywords. No official numbers are committed yet; run [`.github/workflows/benchmark.yml`](.github/workflows/benchmark.yml) (`workflow_dispatch`) or see [`benchmarks/README.md`](benchmarks/README.md) for local exploratory runs.

## Public API

| Class | Methods and Semantics |
| --- | --- |
| `KeywordSearch` | Constructors `()`, `(int characterRange)`, `(boolean caseSensitive)`, `(int characterRange, boolean caseSensitive)` (valid range `[1, 65536]`). `addAll(CharSequence[])` / `addAll(Collection<? extends CharSequence>)` rebuilds and atomically swaps the active set (empty clears matches; exceptions preserve the previous set). `contains(String)` returns `false` on `null` or before `addAll`. |
| `AhoCorasickAutomaton` | Constructors `()`, `(int characterRange)`. Lifecycle `init()` -> `add(CharSequence \| CharSequence[])` -> `build()` (idempotent no-op once built) -> `contains(CharSequence)` -> `clear()`. Out-of-order calls throw `IllegalStateException`; `add` rejects `null` (`NPE`) or `char >= characterRange` (`IAE`). |

## Releases and `0.0.1` Contract Changes

- **`0.2.0` (`pom.xml`):** Java 11 bytecode, zero runtime dependencies; pushing a `v*` tag runs [`.github/workflows/release.yml`](.github/workflows/release.yml) to publish verified JAR, sources, Javadoc, and `SHA256SUMS.txt` on GitHub Releases.
- **Legacy Maven Central (`0.0.1`, Jan 2017):** [`com.zhixiangli:keyword-search:0.0.1`](https://central.sonatype.com/artifact/com.zhixiangli/keyword-search/0.0.1) targets Java 8 with a `guava:21.0` runtime dependency and predates these fixes. Because `zhixiangli.com` is no longer held, any future optional Maven Central upload would use `io.github.zhixiangli`.
- **Changes vs. `0.0.1`:** `MobileDetect` moved out of the JAR into `examples/`; `KeywordSearch.contains(null)` and pre-`addAll` return `false` instead of throwing; `Locale.ROOT` lowercasing applies symmetrically; `AhoCorasickAutomaton.contains` resets on `char >= characterRange` instead of throwing; invalid lifecycle calls throw `IllegalStateException`; repeated `build()` is a safe no-op; `""` matches every non-null string; `characterRange` is validated in constructors.

## Limitations

- **Full Unicode / CJK dictionaries:** Dense `TrieNode[65536]` arrays consume ~262 MB per 1,000 nodes, and characters above `U+FFFF` are scanned as UTF-16 surrogate pairs.
- **Boolean `contains` only:** No `findAll`, match offsets, overlap filtering, attached payloads, or serialization.
- **Whole-set rebuilds:** `KeywordSearch.addAll(...)` replaces the full keyword set rather than adding/removing single keywords incrementally.
- **Single-keyword lookups:** Standard `String.contains` avoids automaton setup overhead when searching for one literal string.

## Links and License

- [Walkthrough](docs/walkthrough.md) · [Benchmarks](benchmarks/README.md) · [Contributing](CONTRIBUTING.md)
- Related zero-dependency Java repo: [zhixiangli/code-similarity](https://github.com/zhixiangli/code-similarity)
- [Apache-2.0 License](LICENSE) · [More projects by @zhixiangli](https://github.com/zhixiangli)

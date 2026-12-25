# keyword-search

[![CI](https://github.com/zhixiangli/keyword-search/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/zhixiangli/keyword-search/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
[![Java 11+](https://img.shields.io/badge/java-11%2B-orange.svg)](pom.xml)

keyword-search is an Apache-2.0, zero-dependency Java implementation of the Aho-Corasick deterministic finite automaton (DFA) built from scratch in a single, annotated 228-line core class for learning multi-keyword string matching.

Alongside [`AhoCorasickAutomaton.java`](src/main/java/com/zhixiangli/keywordsearch/AhoCorasickAutomaton.java) (228 lines), the library includes [`KeywordSearch.java`](src/main/java/com/zhixiangli/keywordsearch/KeywordSearch.java) (108 lines, a case-folding wrapper with atomic keyword-set swaps). The repository also includes a step-by-step [Aho-Corasick walkthrough](docs/walkthrough.md), a standalone [`examples/MobileDetect.java`](examples/MobileDetect.java) User-Agent example (kept outside the library JAR), and a reproducible benchmark harness under [`benchmarks/`](benchmarks/README.md). It compiles to Java 11 bytecode with no compile or runtime dependencies.

## Requirements

- **Runtime:** Java 11+ (compiled with `--release 11`, class file major version `55`)
- **Build and test:** JDK 17 or 21 (tested in CI on Eclipse Temurin; `.java-version` sets `21`)
- **Maven:** No global install required; the repository includes the Maven Wrapper (`./mvnw`, Apache Maven `3.9.16`, plus `mvnw.cmd` on Windows)

## Quick Start

Clone the repository and run the test suite:

```bash
git clone https://github.com/zhixiangli/keyword-search.git
cd keyword-search
./mvnw --batch-mode test
```

### High-level API (`KeywordSearch`)

Save the following as `QuickStart.java`:

```java
import com.zhixiangli.keywordsearch.KeywordSearch;

public class QuickStart {
    public static void main(String[] args) {
        // Case-insensitive by default (Locale.ROOT folding on keywords and input).
        KeywordSearch search = new KeywordSearch();
        search.addAll(new String[] {"a", "bc", "def"});
        System.out.println(search.contains("bef"));
        System.out.println(search.contains("bobcome"));
        System.out.println(search.contains("BOBCOME"));
        System.out.println(search.contains(null));

        // Opt in to exact case-sensitive matching.
        KeywordSearch caseSensitive = new KeywordSearch(true);
        caseSensitive.addAll(new String[] {"Java", "Rust"});
        System.out.println(caseSensitive.contains("Hello Java"));
        System.out.println(caseSensitive.contains("hello java"));
    }
}
```

Compile and run against `target/classes` (no external JARs needed; use `;` instead of `:` on Windows):

```bash
javac -encoding UTF-8 -cp target/classes QuickStart.java
java -cp target/classes:. QuickStart
```

Expected output:

```text
false
true
true
false
true
false
```

### Low-level API (`AhoCorasickAutomaton`)

Use `AhoCorasickAutomaton` directly to follow the explicit `init()` -> `add(...)` -> `build()` -> `contains(...)` lifecycle (always case-sensitive, zero string copying during `contains`):

```java
import com.zhixiangli.keywordsearch.AhoCorasickAutomaton;

public class AutomatonExample {
    public static void main(String[] args) {
        AhoCorasickAutomaton automaton = new AhoCorasickAutomaton();
        automaton.init();
        automaton.add(new String[] {"he", "she", "hers", "his"});
        automaton.build();

        System.out.println(automaton.contains("ushers"));
        System.out.println(automaton.contains("xyz"));
        // Characters outside [0, 256) reset the state to root instead of throwing.
        System.out.println(automaton.contains("a中文his"));
    }
}
```

Expected output:

```text
true
false
true
```

### Example: `MobileDetect`

[`examples/MobileDetect.java`](examples/MobileDetect.java) wraps a static `KeywordSearch` instance populated with a fixed, outdated list of lowercase mobile User-Agent substrings. It lives outside `src/main/java` so it is not packaged into the library JAR, and it is an illustrative example rather than a maintained device-detection database.

Compile and run the standalone example against `target/classes` (use `;` instead of `:` on Windows):

```bash
javac --release 11 -encoding UTF-8 -cp target/classes -d target/examples-classes examples/MobileDetect.java
java -cp target/classes:target/examples-classes MobileDetect
```

Expected output:

```text
false
true
```

## How It Works

`AhoCorasickAutomaton` implements the dense-table DFA variant of Aho-Corasick in four steps:

1. **Trie construction (`init`, `add`):** Each `TrieNode` stores a fixed-size `TrieNode[characterRange]` array (default `256`, covering UTF-16 code units `[0, 256)` for ASCII and ISO-8859-1). Before `build()`, missing edges point back to `root`. `add(...)` checks every character before mutating the trie so a rejected keyword leaves no partial prefix nodes.
2. **Failure links (`build`, BFS):** Starting from `root` with an `ArrayDeque`, `build()` sets `child.fail = current.fail.next[i]` for every non-root parent `current`, pointing each state to the longest proper suffix present in the trie.
3. **Suffix-match folding and DFA completion (`build`):** While traversing, `build()` propagates terminal flags (`child.isEnd = child.isEnd || child.fail.isEnd`) and replaces every missing edge with `current.next[i] = current.fail.next[i]`. Once complete, it publishes the immutable root through a `volatile` field (`builtRoot`).
4. **Single-pass scan (`contains`):** `contains(...)` checks `current.isEnd` before the loop (so an inserted empty keyword `""` matches immediately, including on `""`), then performs one `current = current.next[codeUnit]` transition per `char` with no backtracking or failure-link chasing. Any `char` with code unit `>= characterRange` resets `current` to the root state.

See [docs/walkthrough.md](docs/walkthrough.md) for Mermaid trie and failure-link diagrams plus worked step-by-step traces on `{"a", "bc", "def"}`, `{"he", "she", "hers", "his"}`, and `{"abcd", "bc"}`.

## Complexity

Let `sum(|pattern|)` be the total length of all inserted keywords, `|Σ| = characterRange` be the alphabet size (`256` by default, valid range `[1, 65536]`), and `|text|` be the length of the queried string (measured in UTF-16 `char` code units).

| Operation | Time | Space | Notes |
| --- | --- | --- | --- |
| Build (`init` + `add` + `build`) | `O(sum(\|pattern\|) * \|Σ\|)` | `O(sum(\|pattern\|) * \|Σ\|)` | Plus the single root node of size `\|Σ\|` when no characters are added. At most `sum(\|pattern\|) + 1` nodes exist, each holding a `TrieNode[characterRange]` array. |
| Search (`AhoCorasickAutomaton.contains`) | `O(\|text\|)` | `O(1)` | Independent of keyword count and length; one array lookup per `char`. |
| Search (`KeywordSearch.contains`) | `O(\|text\|)` | `O(\|text\|)` or `O(1)` | Allocates a lowercased copy (`Locale.ROOT`) when `caseSensitive` is `false`; `O(1)` extra space when `true`. |

Because every trie node allocates a full `TrieNode[characterRange]` array, memory grows directly with `characterRange`. For illustration, 1,000 trie nodes hold roughly 1 MB of `next` references at `characterRange = 256`, versus roughly 262 MB (250 MiB) at `characterRange = 65536` (assuming 4-byte compressed references, excluding object headers).

No official throughput or latency numbers are committed yet. To generate reproducible results with a recorded runner specification, trigger the manual `workflow_dispatch` **Benchmark** workflow ([`.github/workflows/benchmark.yml`](.github/workflows/benchmark.yml)) or see [`benchmarks/README.md`](benchmarks/README.md) to run the zero-dependency harness locally for exploration.

## Public API

### `KeywordSearch`

| Member | Behavior |
| --- | --- |
| `KeywordSearch()` | `characterRange = 256`, `caseSensitive = false` (`Locale.ROOT`). |
| `KeywordSearch(int characterRange)` | Valid `characterRange` in `[1, 65536]`, `caseSensitive = false`. |
| `KeywordSearch(boolean caseSensitive)` | `characterRange = 256`, explicit case sensitivity. |
| `KeywordSearch(int characterRange, boolean caseSensitive)` | Explicit `characterRange` in `[1, 65536]` and case sensitivity. |
| `void addAll(CharSequence[] stringArray)` | Builds a fresh automaton and atomically replaces the active keyword set. Rejects `null` arrays or elements with `NullPointerException`; leaves the previous set intact if an exception is thrown. |
| `void addAll(Collection<? extends CharSequence> stringCollection)` | Same replacement semantics for collections. |
| `boolean contains(String str)` | Returns `false` if `str` is `null` or before `addAll` is called; otherwise returns `true` if any active keyword appears as a substring. |

### `AhoCorasickAutomaton`

| Member | Behavior |
| --- | --- |
| `AhoCorasickAutomaton()` | Defaults to `characterRange = 256` (`[0, 256)`). |
| `AhoCorasickAutomaton(int characterRange)` | Valid `characterRange` in `[1, 65536]` (`IllegalArgumentException` otherwise). |
| `void init()` | Initializes a fresh empty trie, discarding any previously built automaton. |
| `void add(CharSequence charSequence)` | Inserts one keyword. Rejects `null` (`NullPointerException`), `char >= characterRange` (`IllegalArgumentException`, no partial nodes inserted), or invalid lifecycle state (`IllegalStateException`). |
| `void add(CharSequence[] stringArray)` | Inserts all keywords in order with the same validation and lifecycle guards. |
| `void build()` | Compiles failure links and full DFA transitions via BFS. Safe no-op if already built; throws `IllegalStateException` before `init()` or after `clear()`. |
| `boolean contains(CharSequence charSequence)` | Returns `false` for `null`. Throws `IllegalStateException` for non-null input when not built. Resets to root on `char >= characterRange`. |
| `void clear()` | Discards the trie and compiled DFA, returning to the uninitialized state. |

## Releases & Maven Central (`0.0.1`)

- **Legacy Maven Central artifact (`0.0.1`):** [`com.zhixiangli:keyword-search:0.0.1`](https://central.sonatype.com/artifact/com.zhixiangli/keyword-search/0.0.1) was published in January 2017. It targets Java 8, depends on `com.google.guava:guava:21.0` at runtime, and predates the fixes in this repository.
- **Educational `0.2.0` GitHub Release:** `pom.xml` sets `<version>0.2.0</version>` and targets Java 11 bytecode (major version `55`) with zero runtime dependencies. Pushing a matching `v*` tag (such as `v0.2.0`) triggers [`.github/workflows/release.yml`](.github/workflows/release.yml) to verify tag/version parity, zero runtime dependencies, Java 11 bytecode, and attach the JAR, sources JAR, Javadoc JAR, and `SHA256SUMS.txt` to a GitHub Release. A `1.0.0` production release is not planned.
- **Future optional Maven Central releases:** The `zhixiangli.com` domain is no longer held, so no further releases will be published under `com.zhixiangli`. Publishing to Maven Central is optional for this educational repository; if a new release is published there, it will use **`io.github.zhixiangli`** (`io.github.zhixiangli:keyword-search`).

### Intentional Contract Changes vs. `0.0.1`

- `com.zhixiangli.keywordsearch.examples.MobileDetect` moved out of the library JAR (`src/main/java`) into standalone [`examples/MobileDetect.java`](examples/MobileDetect.java).

- `KeywordSearch.contains(null)` returns `false` instead of throwing `NullPointerException` (and `contains` before `addAll` also returns `false`).
- `KeywordSearch` applies `Locale.ROOT` lowercasing symmetrically to both keywords and input text when case-insensitive, and adds `caseSensitive` constructors.
- `AhoCorasickAutomaton.contains(...)` resets to the root state on `char >= characterRange` instead of throwing `IllegalArgumentException`.
- Out-of-order `add`, `build`, or non-null `contains` calls throw `IllegalStateException` instead of `NullPointerException`. Calling `build()` more than once is a safe no-op instead of looping indefinitely.
- Adding the empty keyword `""` matches every non-null `CharSequence` (including `""`).
- `characterRange` is validated eagerly in constructors to be within `[1, 65536]`.

## When NOT to Use

- **Full Unicode or CJK keyword sets:** Dense `TrieNode[characterRange]` arrays grow linearly with `characterRange` on every node. Setting `characterRange = 65536` for CJK or broad Unicode dictionaries uses far more memory than a double-array or map-based trie, and characters above `U+FFFF` are treated as UTF-16 surrogate pairs.
- **Match-offset extraction, `findAll`, or replacements:** This library only returns a `boolean` via `contains(...)`. It does not currently provide `findAll`, matched substrings, `(start, end)` offsets, overlap filtering, whole-word matching, or string replacement.
- **Production payloads or persistence:** Keywords cannot be mapped to attached payload values, and compiled automatons cannot be serialized to disk.
- **Incremental keyword updates:** A compiled `AhoCorasickAutomaton` is immutable. `KeywordSearch.addAll(...)` rebuilds and swaps the entire keyword set rather than adding or removing individual keywords.
- **Single-keyword checks:** If you only search for one literal substring, standard `String.contains` avoids building an automaton altogether.

## FAQ

### Why compile to a full DFA instead of following failure links during search?

During `build()`, missing transitions are prefilled from `current.fail.next[i]` and suffix-match flags are folded into `isEnd`. That removes the failure-link loop from `contains(...)`, leaving one array lookup and one boolean check per character. The tradeoff is `O(sum(|pattern|) * |Σ|)` build time and memory instead of sparse trie storage.

### What happens if the input text contains Unicode characters outside `[0, characterRange)`?

`contains(...)` does not throw. Because no inserted keyword can contain a code unit `>= characterRange`, any match in progress cannot continue across that character, so the automaton resets to the root state and keeps scanning (for example, `"a中文his"` still matches `"his"`). Passing an out-of-range character to `add(...)` or `addAll(...)` throws `IllegalArgumentException`.

### Is case-insensitive matching affected by the JVM default locale?

No. When `caseSensitive` is `false` (the default on `KeywordSearch`), both keywords and queried strings are lowercased with `Locale.ROOT`, avoiding locale-specific differences such as Turkish dotted/dotless `I`. Use `new KeywordSearch(true)` or `AhoCorasickAutomaton` directly for exact case-sensitive matching.

### Is `keyword-search` thread-safe?

Concurrent reads are safe once built. `AhoCorasickAutomaton.build()` publishes the immutable DFA through a `volatile` field, so multiple threads may call `contains(...)` concurrently while mutation methods (`init`, `add`, `build`, `clear`) require external synchronization. `KeywordSearch.addAll(...)` builds into a fresh automaton and swaps a `volatile` reference, so concurrent `contains(...)` calls see either the previous or the new keyword set.

### Does calling `KeywordSearch.addAll(...)` append keywords, and what about `""`?

No. Every `addAll(...)` call replaces the entire active keyword set; passing an empty array or collection clears all active matches, and a failed `addAll(...)` leaves the previous set intact. If `""` is inserted as a keyword, `contains(...)` returns `true` for every non-null string (including `""`) and `false` for `null`.

## Repository Layout

- [`src/main/java/com/zhixiangli/keywordsearch/AhoCorasickAutomaton.java`](src/main/java/com/zhixiangli/keywordsearch/AhoCorasickAutomaton.java) — dense-table Aho-Corasick DFA (228 lines)
- [`src/main/java/com/zhixiangli/keywordsearch/KeywordSearch.java`](src/main/java/com/zhixiangli/keywordsearch/KeywordSearch.java) — case-folding wrapper with atomic swaps (108 lines)
- `src/test/java/com/zhixiangli/keywordsearch/` — deterministic JUnit 4 unit tests (`AhoCorasickAutomatonTest`, `KeywordSearchTest`)
- [`docs/walkthrough.md`](docs/walkthrough.md) — step-by-step Mermaid trie and failure-link walkthrough with worked traces
- [`examples/MobileDetect.java`](examples/MobileDetect.java) — standalone User-Agent example (with `MobileDetectTest.java`), excluded from the library JAR
- [`benchmarks/`](benchmarks/README.md) — reproducible zero-dependency benchmark harness and self-checks, paired with [`.github/workflows/benchmark.yml`](.github/workflows/benchmark.yml)

## Links & License

- Walkthrough: [docs/walkthrough.md](docs/walkthrough.md)
- Benchmarks: [benchmarks/README.md](benchmarks/README.md)
- Contributing: [CONTRIBUTING.md](CONTRIBUTING.md)
- Related project: [zhixiangli/code-similarity](https://github.com/zhixiangli/code-similarity) — small, Apache-2.0, zero-dependency Java implementation of LCS and cosine source-code similarity
- Legacy Maven Central artifact: [`com.zhixiangli:keyword-search:0.0.1`](https://central.sonatype.com/artifact/com.zhixiangli/keyword-search/0.0.1)
- Author: [github.com/zhixiangli](https://github.com/zhixiangli)
- License: [Apache-2.0](LICENSE)

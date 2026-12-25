# Benchmarks

This directory holds a zero-dependency Java benchmark harness for `AhoCorasickAutomaton` and `KeywordSearch`. It stays outside `src/main/java` so it is not included in the released library JAR or Maven dependencies.

## Policy for Published Numbers

No benchmark numbers are committed here. Run the **Benchmark** GitHub Actions workflow (`.github/workflows/benchmark.yml`) via `workflow_dispatch` to produce reproducible results on a public runner with a recorded runner specification, commit SHA, and downloadable Markdown and CSV artifacts. Treat local workstation runs as exploratory only.

## Workloads

For each keyword count `k` (default `10,100,1000`), the harness generates deterministic, unique lowercase keywords of length 8 to 12 over `a` through `d` ending with a sentinel `z`, and a synthetic text buffer (default `524288` chars) drawn from `a` through `d`. That forces repeated partial-prefix transitions and DFA fallbacks without accidental early matches.

- `build`: calls `init()`, `add(keywords)`, and `build()` on a fresh `AhoCorasickAutomaton`.
- `automaton-miss`: calls `AhoCorasickAutomaton.contains` on the full miss text.
- `automaton-end-hit`: replaces the trailing characters with one keyword so the match occurs at the end of the scan.
- `automaton-unicode-reset`: inserts `U+4E2D` every 64 characters to exercise the out-of-range reset branch.
- `keyword-search-cs-miss`: calls `KeywordSearch(true).contains` on the miss text.
- `keyword-search-ci-miss`: calls `KeywordSearch(false).contains` on the miss text (includes `Locale.ROOT` lowercasing).
- `string-indexof-miss`: loops over `keywords` calling JDK `String.indexOf` as an internal baseline to illustrate how automaton scan time stays independent of `k`.

Each workload executes `--warmup` iterations followed by `--runs` timed iterations using `System.nanoTime()` on a single thread and reports `median`, `min`, and `max` latency along with median throughput (`M chars/s`) and `ns/char`. Because this is a plain harness rather than JMH, it does not fork the JVM or isolate all JIT and OS jitter.

## Running Locally

Compile the library and benchmark harness:

```bash
./mvnw --batch-mode compile
javac --release 11 -encoding UTF-8 -cp target/classes -d target/bench-classes benchmarks/KeywordSearchBenchmark.java
java -cp target/classes:target/bench-classes KeywordSearchBenchmark \
  --warmup 5 --runs 11 --keywords 10,100,1000 --text-chars 524288 --seed 42 \
  --csv-out target/bench-results.csv
```

Run the harness self-checks:

```bash
javac --release 11 -encoding UTF-8 -cp target/classes -d target/bench-classes \
  benchmarks/KeywordSearchBenchmark.java benchmarks/KeywordSearchBenchmarkTest.java
java -cp target/classes:target/bench-classes KeywordSearchBenchmarkTest
```

On Windows, replace `:` with `;` in `-cp`.

# Contributing to keyword-search

Contributions are welcome. `keyword-search` is an educational, zero-dependency Java repository, so keep changes small, readable, and focused on a single concern.

## Prerequisites

- **JDK 17 or 21** (CI runs Eclipse Temurin 17 and 21; `.java-version` sets `21`). The project compiles with `--release 11`, so production code must stay compatible with Java 11 APIs and syntax.
- **No global Maven install required.** Use the bundled Maven Wrapper (`./mvnw`, Apache Maven `3.9.16`; `mvnw.cmd` on Windows).

## Setup

```bash
git clone https://github.com/zhixiangli/keyword-search.git
cd keyword-search
```

## Running Checks

Run the test suite before opening a pull request (matches `.github/workflows/ci.yml`):

```bash
./mvnw --batch-mode test
```

To also verify standalone example and benchmark checks plus release-profile packaging (JAR, sources JAR, and Javadoc JAR with `-Xdoclint:all`):

```bash
mkdir -p target/examples-classes target/bench-classes
javac --release 11 -encoding UTF-8 -cp target/classes -d target/examples-classes examples/MobileDetect.java examples/MobileDetectTest.java
java -cp target/classes:target/examples-classes MobileDetectTest
javac --release 11 -encoding UTF-8 -cp target/classes -d target/bench-classes benchmarks/KeywordSearchBenchmark.java benchmarks/KeywordSearchBenchmarkTest.java
java -cp target/classes:target/bench-classes KeywordSearchBenchmarkTest
./mvnw --batch-mode -Prelease package -DskipTests
```

## Guidelines

- Target `master` with small, focused pull requests (separate bug fixes, refactors, CI updates, and documentation changes).
- Use [Conventional Commits](https://www.conventionalcommits.org/) for commit messages and PR titles (for example, `fix:`, `feat:`, `docs:`, `test:`, `ci:`, or `chore:`).
- Keep `AhoCorasickAutomaton` self-contained, clearly commented, and free of compile or runtime dependencies.
- Do not add external compile/runtime dependencies to `pom.xml`, and do not commit binary JAR files (including `maven-wrapper.jar`; the wrapper runs in `only-script` mode).
- Add deterministic JUnit 4 unit tests for bug fixes and behavior changes (use fixed seeds for any randomized tests and avoid noisy `System.out` output).
- All contributions are licensed under [Apache-2.0](LICENSE).

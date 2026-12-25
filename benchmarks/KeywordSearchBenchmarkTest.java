import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Random;
import java.util.Set;

/**
 * Standalone regression checks for {@link KeywordSearchBenchmark}.
 */
public final class KeywordSearchBenchmarkTest {

    private KeywordSearchBenchmarkTest() {}

    public static void main(final String[] args) {
        testParseDefaults();
        testParseCustomArgs();
        testParseRejectsInvalidArgs();
        testSummarizeOddAndEvenAndDoesNotMutateInput();
        testGenerateKeywordsDeterministicAndUnique();
        testRunAllAndFormatOutputs();
        System.out.println("KeywordSearchBenchmarkTest: 6 checks passed");
    }

    private static void testParseDefaults() {
        final KeywordSearchBenchmark.Config cfg = KeywordSearchBenchmark.parseArgs(new String[0]);
        assertEquals(5, cfg.warmup, "default warmup");
        assertEquals(11, cfg.runs, "default runs");
        assertTrue(Arrays.equals(new int[] {10, 100, 1000}, cfg.keywordCounts), "default keywords");
        assertEquals(524_288, cfg.textChars, "default textChars");
        assertEquals(42L, cfg.seed, "default seed");
        assertEquals("markdown", cfg.format, "default format");
        assertTrue(cfg.csvOut == null, "default csvOut");
    }

    private static void testParseCustomArgs() {
        final KeywordSearchBenchmark.Config cfg = KeywordSearchBenchmark.parseArgs(new String[] {
            "--warmup", "2",
            "--runs", "4",
            "--keywords", "5, 15",
            "--text-chars", "1024",
            "--seed", "99",
            "--format", "csv",
            "--csv-out", "target/bench.csv"
        });
        assertEquals(2, cfg.warmup, "custom warmup");
        assertEquals(4, cfg.runs, "custom runs");
        assertTrue(Arrays.equals(new int[] {5, 15}, cfg.keywordCounts), "custom keywords");
        assertEquals(1024, cfg.textChars, "custom textChars");
        assertEquals(99L, cfg.seed, "custom seed");
        assertEquals("csv", cfg.format, "custom format");
        assertEquals("target/bench.csv", cfg.csvOut, "custom csvOut");
    }

    private static void testParseRejectsInvalidArgs() {
        final String[][] invalid = new String[][] {
            {"--unknown", "1"},
            {"--warmup"},
            {"--warmup", "-1"},
            {"--runs", "0"},
            {"--runs", "abc"},
            {"--keywords", ""},
            {"--keywords", "10,0"},
            {"--text-chars", "63"},
            {"--format", "json"},
            {"--csv-out", "   "}
        };
        for (final String[] bad : invalid) {
            boolean threw = false;
            try {
                KeywordSearchBenchmark.parseArgs(bad);
            } catch (final IllegalArgumentException expected) {
                threw = true;
            }
            if (!threw) {
                throw new AssertionError("Expected IllegalArgumentException for " + Arrays.toString(bad));
            }
        }
    }

    private static void testSummarizeOddAndEvenAndDoesNotMutateInput() {
        final long[] odd = new long[] {500L, 100L, 300L};
        final KeywordSearchBenchmark.Stats oddStats = KeywordSearchBenchmark.Stats.summarize(odd);
        assertTrue(Arrays.equals(new long[] {500L, 100L, 300L}, odd), "input array must not be mutated");
        assertClose(100.0, oddStats.minNanos, 1e-9, "odd min");
        assertClose(300.0, oddStats.medianNanos, 1e-9, "odd median");
        assertClose(500.0, oddStats.maxNanos, 1e-9, "odd max");

        final long[] even = new long[] {400L, 100L, 300L, 200L};
        final KeywordSearchBenchmark.Stats evenStats = KeywordSearchBenchmark.Stats.summarize(even);
        assertClose(100.0, evenStats.minNanos, 1e-9, "even min");
        assertClose(250.0, evenStats.medianNanos, 1e-9, "even median");
        assertClose(400.0, evenStats.maxNanos, 1e-9, "even max");

        boolean threw = false;
        try {
            KeywordSearchBenchmark.Stats.summarize(new long[0]);
        } catch (final IllegalArgumentException expected) {
            threw = true;
        }
        assertTrue(threw, "empty samples must throw");
    }

    private static void testGenerateKeywordsDeterministicAndUnique() {
        final String[] first = KeywordSearchBenchmark.generateKeywords(new Random(7L), 50);
        final String[] second = KeywordSearchBenchmark.generateKeywords(new Random(7L), 50);
        assertEquals(50, first.length, "keyword count");
        assertTrue(Arrays.equals(first, second), "keyword generation must be deterministic");
        final Set<String> unique = new HashSet<>(Arrays.asList(first));
        assertEquals(50, unique.size(), "keywords must be unique");
        for (final String kw : first) {
            assertTrue(kw.length() >= 8 && kw.length() <= 12, "keyword length in [8, 12]");
            assertTrue(kw.endsWith("z"), "keyword ends with sentinel z");
        }
    }

    private static void testRunAllAndFormatOutputs() {
        final KeywordSearchBenchmark.Config cfg = KeywordSearchBenchmark.parseArgs(new String[] {
            "--warmup", "1",
            "--runs", "3",
            "--keywords", "4,8",
            "--text-chars", "512",
            "--seed", "42"
        });
        final List<KeywordSearchBenchmark.Result> results = KeywordSearchBenchmark.runAll(cfg);
        assertEquals(14, results.size(), "7 workloads x 2 keyword counts");
        for (final KeywordSearchBenchmark.Result r : results) {
            assertTrue(r.stats.minNanos <= r.stats.medianNanos, "min <= median for " + r.workload);
            assertTrue(r.stats.medianNanos <= r.stats.maxNanos, "median <= max for " + r.workload);
        }

        final String md = KeywordSearchBenchmark.formatMarkdown(cfg, results);
        assertTrue(md.contains("| Workload |"), "markdown header");
        assertTrue(md.contains("| `build` |"), "markdown build row");
        assertTrue(md.contains("| `automaton-miss` |"), "markdown automaton-miss row");
        assertTrue(md.contains("| `string-indexof-miss` |"), "markdown baseline row");
        assertTrue(md.contains("warmup=1, runs=3, seed=42"), "markdown config metadata");

        final String csv = KeywordSearchBenchmark.formatCsv(results);
        final String[] lines = csv.trim().split("\\R");
        assertEquals(15, lines.length, "csv header + 14 rows");
        assertEquals(
                "workload,keywords,text_chars,median_ms,min_ms,max_ms,median_mchars_per_sec,median_ns_per_char,checksum",
                lines[0],
                "csv header");
    }

    private static void assertEquals(final Object expected, final Object actual, final String message) {
        if (!expected.equals(actual)) {
            throw new AssertionError(message + ": expected <" + expected + ">, got <" + actual + ">");
        }
    }

    private static void assertTrue(final boolean condition, final String message) {
        if (!condition) {
            throw new AssertionError(message);
        }
    }

    private static void assertClose(
            final double expected, final double actual, final double delta, final String message) {
        if (Math.abs(expected - actual) > delta) {
            throw new AssertionError(message + ": expected <" + expected + ">, got <" + actual + ">");
        }
    }
}

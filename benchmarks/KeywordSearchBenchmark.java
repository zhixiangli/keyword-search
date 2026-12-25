import com.zhixiangli.keywordsearch.AhoCorasickAutomaton;
import com.zhixiangli.keywordsearch.KeywordSearch;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Random;
import java.util.Set;
import java.util.function.BooleanSupplier;

/**
 * Reproducible, zero-dependency benchmark harness for {@link AhoCorasickAutomaton} and
 * {@link KeywordSearch}.
 *
 * <p>Keywords have length 8 to 12 over {@code 'a'..'d'} followed by a sentinel {@code 'z'}, while
 * miss texts are drawn strictly from {@code 'a'..'d'}. That forces deep partial-prefix traversal
 * and DFA fallback transitions without accidental early matches. A plain JDK
 * {@link String#indexOf(String)} loop is included as an internal baseline to illustrate how
 * automaton scan time stays independent of keyword count.
 *
 * <p>Official results are intended to be generated on public GitHub Actions runners via
 * {@code .github/workflows/benchmark.yml} rather than developer workstations.
 */
public final class KeywordSearchBenchmark {

    private static final int MIN_KEYWORD_LENGTH = 8;
    private static final int MAX_KEYWORD_LENGTH = 12;
    private static final int ALPHABET_SPAN = 4; // 'a'..'d'
    private static final char SENTINEL = 'z';
    private static final char UNICODE_RESET_CHAR = '\u4e2d';
    private static final int MIN_TEXT_CHARS = 64;
    private static final int UNICODE_RESET_STRIDE = 64;

    private KeywordSearchBenchmark() {}

    static final class Config {
        final int warmup;
        final int runs;
        final int[] keywordCounts;
        final int textChars;
        final long seed;
        final String format;
        final String csvOut;

        Config(
                final int warmup,
                final int runs,
                final int[] keywordCounts,
                final int textChars,
                final long seed,
                final String format,
                final String csvOut) {
            this.warmup = warmup;
            this.runs = runs;
            this.keywordCounts = keywordCounts;
            this.textChars = textChars;
            this.seed = seed;
            this.format = format;
            this.csvOut = csvOut;
        }
    }

    static final class Stats {
        final double minNanos;
        final double medianNanos;
        final double maxNanos;

        Stats(final double minNanos, final double medianNanos, final double maxNanos) {
            this.minNanos = minNanos;
            this.medianNanos = medianNanos;
            this.maxNanos = maxNanos;
        }

        static Stats summarize(final long[] samplesNanos) {
            if (samplesNanos == null || samplesNanos.length == 0) {
                throw new IllegalArgumentException("samplesNanos must not be empty");
            }
            final long[] sorted = Arrays.copyOf(samplesNanos, samplesNanos.length);
            Arrays.sort(sorted);
            final int n = sorted.length;
            final double median = (n % 2 == 1)
                    ? sorted[n / 2]
                    : ((double) sorted[n / 2 - 1] + (double) sorted[n / 2]) / 2.0;
            return new Stats(sorted[0], median, sorted[n - 1]);
        }
    }

    static final class Result {
        final String workload;
        final int keywordCount;
        final int textChars;
        final Stats stats;
        final long checksum;

        Result(
                final String workload,
                final int keywordCount,
                final int textChars,
                final Stats stats,
                final long checksum) {
            this.workload = workload;
            this.keywordCount = keywordCount;
            this.textChars = textChars;
            this.stats = stats;
            this.checksum = checksum;
        }
    }

    public static void main(final String[] args) throws IOException {
        final Config config;
        try {
            config = parseArgs(args);
        } catch (final IllegalArgumentException e) {
            System.err.println("Invalid arguments: " + e.getMessage());
            System.err.println("Usage: KeywordSearchBenchmark [--warmup N] [--runs N] "
                    + "[--keywords 10,100,1000] [--text-chars N] [--seed N] "
                    + "[--format markdown|csv] [--csv-out PATH]");
            System.exit(2);
            return;
        }
        final List<Result> results = runAll(config);
        final String csv = formatCsv(results);
        if (config.csvOut != null) {
            final Path out = Path.of(config.csvOut);
            final Path parent = out.toAbsolutePath().getParent();
            if (parent != null) {
                Files.createDirectories(parent);
            }
            Files.writeString(out, csv, StandardCharsets.UTF_8);
        }
        if ("csv".equals(config.format)) {
            System.out.print(csv);
        } else {
            System.out.print(formatMarkdown(config, results));
        }
    }

    static Config parseArgs(final String[] args) {
        int warmup = 5;
        int runs = 11;
        int[] keywordCounts = new int[] {10, 100, 1000};
        int textChars = 524_288;
        long seed = 42L;
        String format = "markdown";
        String csvOut = null;

        for (int i = 0; i < args.length; ++i) {
            final String flag = args[i];
            if (i + 1 >= args.length) {
                throw new IllegalArgumentException("Missing value for " + flag);
            }
            final String value = args[++i];
            switch (flag) {
                case "--warmup":
                    warmup = parseInt(flag, value, 0);
                    break;
                case "--runs":
                    runs = parseInt(flag, value, 1);
                    break;
                case "--keywords":
                    keywordCounts = parseKeywordCounts(value);
                    break;
                case "--text-chars":
                    textChars = parseInt(flag, value, MIN_TEXT_CHARS);
                    break;
                case "--seed":
                    try {
                        seed = Long.parseLong(value.trim());
                    } catch (final NumberFormatException e) {
                        throw new IllegalArgumentException("--seed must be a long: " + value, e);
                    }
                    break;
                case "--format":
                    if (!"markdown".equals(value) && !"csv".equals(value)) {
                        throw new IllegalArgumentException("--format must be markdown or csv: " + value);
                    }
                    format = value;
                    break;
                case "--csv-out":
                    if (value.trim().isEmpty()) {
                        throw new IllegalArgumentException("--csv-out must not be empty");
                    }
                    csvOut = value;
                    break;
                default:
                    throw new IllegalArgumentException("Unknown flag: " + flag);
            }
        }
        return new Config(warmup, runs, keywordCounts, textChars, seed, format, csvOut);
    }

    private static int parseInt(final String flag, final String value, final int minInclusive) {
        final int parsed;
        try {
            parsed = Integer.parseInt(value.trim());
        } catch (final NumberFormatException e) {
            throw new IllegalArgumentException(flag + " must be an integer: " + value, e);
        }
        if (parsed < minInclusive) {
            throw new IllegalArgumentException(flag + " must be >= " + minInclusive + ": " + parsed);
        }
        return parsed;
    }

    private static int[] parseKeywordCounts(final String value) {
        final String trimmed = value.trim();
        if (trimmed.isEmpty()) {
            throw new IllegalArgumentException("--keywords must not be empty");
        }
        final String[] parts = trimmed.split(",");
        final int[] counts = new int[parts.length];
        for (int i = 0; i < parts.length; ++i) {
            counts[i] = parseInt("--keywords", parts[i], 1);
        }
        return counts;
    }

    static String[] generateKeywords(final Random rng, final int count) {
        final Set<String> keywords = new LinkedHashSet<>(count * 2);
        while (keywords.size() < count) {
            final int len = MIN_KEYWORD_LENGTH + rng.nextInt(MAX_KEYWORD_LENGTH - MIN_KEYWORD_LENGTH + 1);
            final char[] buf = new char[len];
            for (int i = 0; i < len - 1; ++i) {
                buf[i] = (char) ('a' + rng.nextInt(ALPHABET_SPAN));
            }
            buf[len - 1] = SENTINEL;
            keywords.add(new String(buf));
        }
        return keywords.toArray(new String[0]);
    }

    private static String generateMissText(final Random rng, final int length) {
        final char[] buf = new char[length];
        for (int i = 0; i < length; ++i) {
            buf[i] = (char) ('a' + rng.nextInt(ALPHABET_SPAN));
        }
        return new String(buf);
    }

    private static String withTrailingKeyword(final String missText, final String keyword) {
        return missText.substring(0, missText.length() - keyword.length()) + keyword;
    }

    private static String withUnicodeResets(final String missText) {
        final char[] buf = missText.toCharArray();
        for (int i = UNICODE_RESET_STRIDE - 1; i < buf.length; i += UNICODE_RESET_STRIDE) {
            buf[i] = UNICODE_RESET_CHAR;
        }
        return new String(buf);
    }

    static List<Result> runAll(final Config config) {
        final List<Result> results = new ArrayList<>(config.keywordCounts.length * 7);
        for (final int count : config.keywordCounts) {
            final Random rng = new Random(config.seed ^ (31L * count));
            final String[] keywords = generateKeywords(rng, count);
            final String missText = generateMissText(rng, config.textChars);
            final String endHitText = withTrailingKeyword(missText, keywords[count / 2]);
            final String unicodeText = withUnicodeResets(missText);

            final AhoCorasickAutomaton automaton = new AhoCorasickAutomaton();
            automaton.init();
            automaton.add(keywords);
            automaton.build();

            final KeywordSearch caseSensitive = new KeywordSearch(true);
            caseSensitive.addAll(keywords);
            final KeywordSearch caseInsensitive = new KeywordSearch(false);
            caseInsensitive.addAll(keywords);

            results.add(measureBuild(config, keywords));
            results.add(measureScan(config, "automaton-miss", count, config.textChars, false,
                    () -> automaton.contains(missText)));
            results.add(measureScan(config, "automaton-end-hit", count, config.textChars, true,
                    () -> automaton.contains(endHitText)));
            results.add(measureScan(config, "automaton-unicode-reset", count, config.textChars, false,
                    () -> automaton.contains(unicodeText)));
            results.add(measureScan(config, "keyword-search-cs-miss", count, config.textChars, false,
                    () -> caseSensitive.contains(missText)));
            results.add(measureScan(config, "keyword-search-ci-miss", count, config.textChars, false,
                    () -> caseInsensitive.contains(missText)));
            results.add(measureScan(config, "string-indexof-miss", count, config.textChars, false,
                    () -> containsIndexOf(missText, keywords)));
        }
        return results;
    }

    private static Result measureBuild(final Config config, final String[] keywords) {
        long checksum = 0L;
        for (int i = 0; i < config.warmup; ++i) {
            checksum ^= buildOnce(keywords);
        }
        final long[] samples = new long[config.runs];
        for (int i = 0; i < config.runs; ++i) {
            final long start = System.nanoTime();
            final long token = buildOnce(keywords);
            samples[i] = System.nanoTime() - start;
            checksum ^= token;
        }
        return new Result("build", keywords.length, 0, Stats.summarize(samples), checksum);
    }

    private static long buildOnce(final String[] keywords) {
        final AhoCorasickAutomaton ac = new AhoCorasickAutomaton();
        ac.init();
        ac.add(keywords);
        ac.build();
        return System.identityHashCode(ac);
    }

    private static Result measureScan(
            final Config config,
            final String workload,
            final int keywordCount,
            final int textChars,
            final boolean expected,
            final BooleanSupplier op) {
        long checksum = 0L;
        for (int i = 0; i < config.warmup; ++i) {
            final boolean actual = op.getAsBoolean();
            if (actual != expected) {
                throw new AssertionError(workload + ": expected " + expected + ", got " + actual);
            }
            checksum += actual ? 1L : 0L;
        }
        final long[] samples = new long[config.runs];
        for (int i = 0; i < config.runs; ++i) {
            final long start = System.nanoTime();
            final boolean actual = op.getAsBoolean();
            samples[i] = System.nanoTime() - start;
            if (actual != expected) {
                throw new AssertionError(workload + ": expected " + expected + ", got " + actual);
            }
            checksum += actual ? 1L : 0L;
        }
        return new Result(workload, keywordCount, textChars, Stats.summarize(samples), checksum);
    }

    private static boolean containsIndexOf(final String text, final String[] keywords) {
        for (final String keyword : keywords) {
            if (text.indexOf(keyword) >= 0) {
                return true;
            }
        }
        return false;
    }

    static String formatMarkdown(final Config config, final List<Result> results) {
        final StringBuilder sb = new StringBuilder();
        sb.append("| Workload | Keywords | Text chars | Median (ms) | Min (ms) | Max (ms) | ")
                .append("Median (M chars/s) | Median (ns/char) |\n");
        sb.append("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |\n");
        long combinedChecksum = 0L;
        for (final Result r : results) {
            combinedChecksum ^= r.checksum;
            final double medMs = r.stats.medianNanos / 1_000_000.0;
            final double minMs = r.stats.minNanos / 1_000_000.0;
            final double maxMs = r.stats.maxNanos / 1_000_000.0;
            final String textCol = r.textChars > 0 ? Integer.toString(r.textChars) : "-";
            final String rateCol = r.textChars > 0 && r.stats.medianNanos > 0.0
                    ? String.format(Locale.ROOT, "%.2f", (r.textChars * 1_000.0) / r.stats.medianNanos)
                    : "-";
            final String nsCol = r.textChars > 0
                    ? String.format(Locale.ROOT, "%.2f", r.stats.medianNanos / r.textChars)
                    : "-";
            sb.append(String.format(
                    Locale.ROOT,
                    "| `%s` | %d | %s | %.3f | %.3f | %.3f | %s | %s |\n",
                    r.workload, r.keywordCount, textCol, medMs, minMs, maxMs, rateCol, nsCol));
        }
        sb.append('\n');
        sb.append(String.format(
                Locale.ROOT,
                "Config: warmup=%d, runs=%d, seed=%d, text_chars=%d. JVM: %s (%s). OS: %s %s. "
                        + "Checksum: %d.%n",
                config.warmup,
                config.runs,
                config.seed,
                config.textChars,
                System.getProperty("java.version"),
                System.getProperty("java.vm.name"),
                System.getProperty("os.name"),
                System.getProperty("os.arch"),
                combinedChecksum));
        return sb.toString();
    }

    static String formatCsv(final List<Result> results) {
        final StringBuilder sb = new StringBuilder();
        sb.append("workload,keywords,text_chars,median_ms,min_ms,max_ms,"
                + "median_mchars_per_sec,median_ns_per_char,checksum\n");
        for (final Result r : results) {
            final double medMs = r.stats.medianNanos / 1_000_000.0;
            final double minMs = r.stats.minNanos / 1_000_000.0;
            final double maxMs = r.stats.maxNanos / 1_000_000.0;
            final String rateCol = r.textChars > 0 && r.stats.medianNanos > 0.0
                    ? String.format(Locale.ROOT, "%.2f", (r.textChars * 1_000.0) / r.stats.medianNanos)
                    : "";
            final String nsCol = r.textChars > 0
                    ? String.format(Locale.ROOT, "%.2f", r.stats.medianNanos / r.textChars)
                    : "";
            sb.append(String.format(
                    Locale.ROOT,
                    "%s,%d,%d,%.3f,%.3f,%.3f,%s,%s,%d%n",
                    r.workload, r.keywordCount, r.textChars, medMs, minMs, maxMs, rateCol, nsCol, r.checksum));
        }
        return sb.toString();
    }
}

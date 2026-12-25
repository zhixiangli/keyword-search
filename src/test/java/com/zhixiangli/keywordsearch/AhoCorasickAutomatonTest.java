package com.zhixiangli.keywordsearch;

import org.junit.Test;

import java.util.Random;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

/**
 * Deterministic unit tests for {@link AhoCorasickAutomaton}.
 *
 * @author lizhixiang
 */
public class AhoCorasickAutomatonTest {

    @Test
    public void testMatchesIndexOfWithFixedSeed() {
        final Random random = new Random(42L);
        final AhoCorasickAutomaton ac = new AhoCorasickAutomaton();
        boolean sawTrue = false;
        boolean sawFalse = false;

        for (int trial = 0; trial < 200; ++trial) {
            final int keywordCount = random.nextInt(15);
            final String[] keywords = new String[keywordCount];
            for (int i = 0; i < keywordCount; ++i) {
                keywords[i] = randomString(random, 1 + random.nextInt(6));
            }
            final String text = randomString(random, random.nextInt(120));

            boolean expected = false;
            for (final String keyword : keywords) {
                if (text.indexOf(keyword) >= 0) {
                    expected = true;
                    break;
                }
            }

            ac.init();
            ac.add(keywords);
            ac.build();
            final boolean actual = ac.contains(text);

            assertEquals("trial=" + trial, expected, actual);
            sawTrue |= expected;
            sawFalse |= !expected;
        }
        assertTrue("expected at least one positive match", sawTrue);
        assertTrue("expected at least one negative match", sawFalse);
    }

    @Test
    public void testOverlappingAndSuffixMatches() {
        final AhoCorasickAutomaton classic = buildAutomaton("he", "she", "hers", "his");
        assertTrue(classic.contains("ushers"));
        assertTrue(classic.contains("ahish"));
        assertTrue(classic.contains("she"));
        assertTrue(classic.contains("he"));
        assertFalse(classic.contains("h"));
        assertFalse(classic.contains("xyz"));

        final AhoCorasickAutomaton suffix = buildAutomaton("bc", "c");
        assertTrue(suffix.contains("bc"));
        assertTrue(suffix.contains("c"));
        assertTrue(suffix.contains("ac"));
        assertFalse(suffix.contains("ab"));

        final AhoCorasickAutomaton interiorSuffix = buildAutomaton("abcd", "bc");
        assertTrue(interiorSuffix.contains("abc"));
        assertFalse(interiorSuffix.contains("abx"));

        final AhoCorasickAutomaton deepSuffix = buildAutomaton("xabc", "c");
        assertTrue(deepSuffix.contains("xabcy"));
        assertFalse(deepSuffix.contains("xabx"));

        final AhoCorasickAutomaton repeated = buildAutomaton("ababc");
        assertTrue(repeated.contains("abababc"));
        assertFalse(repeated.contains("ababab"));
    }

    @Test
    public void testEmptyKeywordMatchesAnyNonNullInput() {
        final AhoCorasickAutomaton withEmpty = buildAutomaton("");
        assertTrue(withEmpty.contains(""));
        assertTrue(withEmpty.contains("abc"));
        assertTrue(withEmpty.contains("\u4e2d\u6587"));
        assertFalse(withEmpty.contains(null));

        final AhoCorasickAutomaton withoutEmpty = buildAutomaton("a");
        assertFalse(withoutEmpty.contains(""));

        final AhoCorasickAutomaton noKeywords = buildAutomaton();
        assertFalse(noKeywords.contains(""));
        assertFalse(noKeywords.contains("a"));
    }

    @Test
    public void testOutOfRangeUnicodeInContainsResetsToRoot() {
        final AhoCorasickAutomaton ac = buildAutomaton("ab", "bc");
        assertTrue(ac.contains("a\u4e2d\u6587bc"));
        assertFalse(ac.contains("\u4e2d\u6587"));

        final AhoCorasickAutomaton splitMatch = buildAutomaton("abc");
        assertFalse(splitMatch.contains("a\u4e2d\u6587bc"));
    }

    @Test
    public void testFullUtf16AndMinimalCharacterRanges() {
        final AhoCorasickAutomaton unicode = new AhoCorasickAutomaton(65536);
        unicode.init();
        unicode.add("\u4e2d\u6587");
        unicode.build();
        assertTrue(unicode.contains("hello\u4e2d\u6587world"));
        assertFalse(unicode.contains("hello"));

        final AhoCorasickAutomaton minimal = new AhoCorasickAutomaton(1);
        minimal.init();
        minimal.add("\0");
        minimal.build();
        assertTrue(minimal.contains("a\0b"));
        assertFalse(minimal.contains("ab"));
    }

    @Test(timeout = 2000L)
    public void testDoubleBuildIsNoOp() {
        final AhoCorasickAutomaton ac = buildAutomaton("he", "she", "aa");
        ac.build();
        ac.build();
        assertTrue(ac.contains("ushers"));
        assertTrue(ac.contains("baa"));
        assertFalse(ac.contains("xyz"));
    }

    @Test
    public void testLifecycleGuardsAndClear() {
        final AhoCorasickAutomaton ac = new AhoCorasickAutomaton();
        assertFalse(ac.contains(null));
        assertThrows(IllegalStateException.class, () -> ac.add("a"));
        assertThrows(IllegalStateException.class, () -> ac.add(new String[0]));
        assertThrows(IllegalStateException.class, ac::build);
        assertThrows(IllegalStateException.class, () -> ac.contains("a"));

        ac.init();
        assertFalse(ac.contains(null));
        ac.add("old");
        assertThrows(IllegalStateException.class, () -> ac.contains("old"));

        ac.build();
        assertTrue(ac.contains("old"));
        assertThrows(IllegalStateException.class, () -> ac.add("new"));
        assertThrows(IllegalStateException.class, () -> ac.add(new String[]{"new"}));
        assertThrows(IllegalStateException.class, () -> ac.add(new String[0]));

        ac.clear();
        assertThrows(IllegalStateException.class, () -> ac.contains("old"));
        assertThrows(IllegalStateException.class, () -> ac.add("new"));
        assertThrows(IllegalStateException.class, ac::build);

        ac.init();
        ac.add("fresh");
        ac.build();
        assertFalse(ac.contains("old"));
        assertTrue(ac.contains("fresh"));
    }

    @Test
    public void testNullAndRangeValidation() {
        assertThrows(IllegalArgumentException.class, () -> new AhoCorasickAutomaton(0));
        assertThrows(IllegalArgumentException.class, () -> new AhoCorasickAutomaton(-1));
        assertThrows(IllegalArgumentException.class, () -> new AhoCorasickAutomaton(Integer.MIN_VALUE));
        assertThrows(IllegalArgumentException.class, () -> new AhoCorasickAutomaton(65537));

        final AhoCorasickAutomaton ac = new AhoCorasickAutomaton(128);
        ac.init();
        assertThrows(NullPointerException.class, () -> ac.add((CharSequence) null));
        assertThrows(NullPointerException.class, () -> ac.add((CharSequence[]) null));
        assertThrows(NullPointerException.class, () -> ac.add(new CharSequence[]{"ok", null}));

        final IllegalArgumentException error =
                assertThrows(IllegalArgumentException.class, () -> ac.add("xy\u4e2d"));
        assertTrue(error.getMessage().contains("U+4E2D"));
        assertThrows(IllegalArgumentException.class, () -> ac.add("\u0080"));

        ac.add("\u007f");
        ac.build();
        assertTrue(ac.contains("ok"));
        assertTrue(ac.contains("\u007f"));
        assertFalse(ac.contains("xy"));
    }

    private static AhoCorasickAutomaton buildAutomaton(final String... keywords) {
        final AhoCorasickAutomaton ac = new AhoCorasickAutomaton();
        ac.init();
        ac.add(keywords);
        ac.build();
        return ac;
    }

    private static String randomString(final Random random, final int length) {
        final StringBuilder sb = new StringBuilder(length);
        for (int i = 0; i < length; ++i) {
            sb.append((char) ('a' + random.nextInt(4)));
        }
        return sb.toString();
    }
}

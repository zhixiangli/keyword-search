package com.zhixiangli.keywordsearch;

import org.junit.Test;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

/**
 * Unit tests for {@link KeywordSearch}.
 */
public class KeywordSearchTest {

    @Test
    public void testReadmeExample() {
        final KeywordSearch keywordSearch = new KeywordSearch();
        keywordSearch.addAll(new String[]{"a", "bc", "def"});
        assertFalse(keywordSearch.contains("bef"));
        assertTrue(keywordSearch.contains("bobcome"));
    }

    @Test
    public void testSymmetricCaseInsensitiveMatchingByDefault() {
        final KeywordSearch search = new KeywordSearch();
        search.addAll(List.of("ANDROID", "iPhone", "hello"));
        assertTrue(search.contains("android device"));
        assertTrue(search.contains("ANDROID"));
        assertTrue(search.contains("my IPHONE"));
        assertTrue(search.contains("my iphone"));
        assertTrue(search.contains("say HELLO"));
        assertFalse(search.contains("windows"));
    }

    @Test
    public void testCaseSensitiveMatching() {
        for (final KeywordSearch search : List.of(new KeywordSearch(true), new KeywordSearch(256, true))) {
            search.addAll(new String[]{"Hello", "World"});
            assertTrue(search.contains("say Hello"));
            assertTrue(search.contains("World!"));
            assertFalse(search.contains("say hello"));
            assertFalse(search.contains("say HELLO"));
            assertFalse(search.contains("world"));
        }
    }

    @Test
    public void testCustomCharacterRange() {
        final KeywordSearch ascii = new KeywordSearch(128, false);
        ascii.addAll(new String[]{"ABC"});
        assertFalse(ascii.contains("a\u0080bc"));
        assertTrue(ascii.contains("a\u0080AbC"));

        ascii.addAll(new String[]{"BC"});
        assertTrue(ascii.contains("a\u0080bc"));
        assertThrows(IllegalArgumentException.class, () -> ascii.addAll(new String[]{"\u0080"}));
        // Failed addAll leaves the previous automaton intact.
        assertTrue(ascii.contains("bc"));

        final KeywordSearch defaultCase = new KeywordSearch(128);
        defaultCase.addAll(new String[]{"HI"});
        assertTrue(defaultCase.contains("hi"));

        assertThrows(IllegalArgumentException.class, () -> new KeywordSearch(0));
        assertThrows(IllegalArgumentException.class, () -> new KeywordSearch(65537, true));
    }

    @Test
    public void testCaseFoldingUsesLocaleRootUnderTurkishLocale() {
        final Locale previous = Locale.getDefault();
        try {
            Locale.setDefault(Locale.forLanguageTag("tr"));
            final KeywordSearch search = new KeywordSearch();
            search.addAll(new String[]{"I", "IPHONE"});
            assertTrue(search.contains("i"));
            assertTrue(search.contains("I"));
            assertTrue(search.contains("iphone"));
            assertTrue(search.contains("iPhone"));

            search.addAll(new String[]{"i", "iphone"});
            assertTrue(search.contains("I"));
            assertTrue(search.contains("IPHONE"));
        } finally {
            Locale.setDefault(previous);
        }
    }

    @Test
    public void testNullAndBeforeAddAll() {
        final KeywordSearch search = new KeywordSearch();
        assertFalse(search.contains(null));
        assertFalse(search.contains("anything"));
        assertFalse(search.contains(""));

        search.addAll(new String[]{""});
        assertFalse(search.contains(null));
        assertTrue(search.contains(""));
    }

    @Test
    public void testAddAllReplacesPreviousKeywordsAndRejectsNulls() {
        final KeywordSearch search = new KeywordSearch();
        search.addAll(new String[]{"alpha"});
        assertTrue(search.contains("alpha"));
        assertFalse(search.contains("beta"));

        search.addAll(new String[]{"beta"});
        assertFalse(search.contains("alpha"));
        assertTrue(search.contains("beta"));

        assertThrows(NullPointerException.class, () -> search.addAll((CharSequence[]) null));
        assertThrows(NullPointerException.class, () -> search.addAll((List<String>) null));
        assertThrows(NullPointerException.class, () -> search.addAll(new CharSequence[]{"gamma", null}));
        assertThrows(NullPointerException.class, () -> search.addAll(Arrays.asList("gamma", null)));
        assertTrue(search.contains("beta"));
        assertFalse(search.contains("gamma"));

        search.addAll(Collections.emptyList());
        assertFalse(search.contains("beta"));
    }
}

package com.zhixiangli.keywordsearch;

import java.util.Collection;
import java.util.Locale;
import java.util.Objects;

/**
 * High-level wrapper around {@link AhoCorasickAutomaton} for checking whether a string contains
 * any keyword from a configured set.
 *
 * <p>Matching is case-insensitive by default using {@link Locale#ROOT} folding on both keywords
 * and queried text. Each {@link #addAll(CharSequence[])} call builds a fresh automaton and
 * atomically publishes it, replacing the previous keyword set while keeping concurrent
 * {@link #contains(String)} calls safe.
 *
 * @author lizhixiang
 */
public class KeywordSearch {

    private final int characterRange;
    private final boolean caseSensitive;
    private volatile AhoCorasickAutomaton automaton;

    /**
     * Creates a case-insensitive searcher supporting characters in {@code [0, 256)}.
     */
    public KeywordSearch() {
        this(AhoCorasickAutomaton.DEFAULT_CHARACTER_RANGE, false);
    }

    /**
     * Creates a case-insensitive searcher supporting characters in {@code [0, characterRange)}.
     *
     * @param characterRange alphabet size; must be in {@code [1, 65536]}.
     */
    public KeywordSearch(final int characterRange) {
        this(characterRange, false);
    }

    /**
     * Creates a searcher supporting characters in {@code [0, 256)}.
     *
     * @param caseSensitive {@code true} for exact-case matching; {@code false} for {@link Locale#ROOT}
     *     case-insensitive matching.
     */
    public KeywordSearch(final boolean caseSensitive) {
        this(AhoCorasickAutomaton.DEFAULT_CHARACTER_RANGE, caseSensitive);
    }

    /**
     * Creates a searcher with an explicit alphabet size and case sensitivity.
     *
     * @param characterRange alphabet size; must be in {@code [1, 65536]}.
     * @param caseSensitive {@code true} for exact-case matching; {@code false} for {@link Locale#ROOT}
     *     case-insensitive matching.
     */
    public KeywordSearch(final int characterRange, final boolean caseSensitive) {
        AhoCorasickAutomaton.validateCharacterRange(characterRange);
        this.characterRange = characterRange;
        this.caseSensitive = caseSensitive;
    }

    /**
     * Builds and replaces the active keyword set from {@code stringArray}.
     *
     * @param stringArray keywords to index; neither the array nor its elements may be {@code null}.
     */
    public void addAll(final CharSequence[] stringArray) {
        Objects.requireNonNull(stringArray, "stringArray must not be null");
        final AhoCorasickAutomaton fresh = new AhoCorasickAutomaton(characterRange);
        fresh.init();
        for (final CharSequence keyword : stringArray) {
            Objects.requireNonNull(keyword, "keyword must not be null");
            fresh.add(normalize(keyword));
        }
        fresh.build();
        this.automaton = fresh;
    }

    /**
     * Builds and replaces the active keyword set from {@code stringCollection}.
     *
     * @param stringCollection keywords to index; neither the collection nor its elements may be {@code null}.
     */
    public void addAll(final Collection<? extends CharSequence> stringCollection) {
        Objects.requireNonNull(stringCollection, "stringCollection must not be null");
        addAll(stringCollection.toArray(new CharSequence[0]));
    }

    /**
     * Returns whether {@code str} contains any keyword from the active keyword set.
     *
     * @param str string to scan, or {@code null}.
     * @return {@code false} if {@code str} is {@code null} or no keywords have been added; otherwise
     *     {@code true} if any active keyword occurs as a substring of {@code str}.
     */
    public boolean contains(final String str) {
        final AhoCorasickAutomaton current = automaton;
        if (str == null || current == null) {
            return false;
        }
        return current.contains(normalize(str));
    }

    private CharSequence normalize(final CharSequence input) {
        return caseSensitive ? input : input.toString().toLowerCase(Locale.ROOT);
    }
}

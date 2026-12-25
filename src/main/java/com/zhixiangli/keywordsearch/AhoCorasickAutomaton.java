package com.zhixiangli.keywordsearch;

import java.util.ArrayDeque;
import java.util.Arrays;
import java.util.Locale;
import java.util.Objects;
import java.util.Queue;

/**
 * Dense-table Aho-Corasick automaton compiled into a deterministic finite automaton (DFA).
 *
 * <p>Lifecycle: {@link #init()}, then {@link #add(CharSequence)} / {@link #add(CharSequence[])},
 * then {@link #build()}, then {@link #contains(CharSequence)}. Once {@link #build()} finishes, the
 * compiled DFA is immutable and safely published via a {@code volatile} field for concurrent
 * {@link #contains(CharSequence)} reads; mutation methods require external synchronization.
 *
 * @author lizhixiang
 */
public class AhoCorasickAutomaton {

    /** Default alphabet size covering unsigned bytes / ISO-8859-1 ({@code [0, 256)}). */
    static final int DEFAULT_CHARACTER_RANGE = 1 << 8;

    /** Maximum alphabet size covering all UTF-16 {@code char} code units ({@code [0, 65536)}). */
    static final int MAX_CHARACTER_RANGE = Character.MAX_VALUE + 1;

    private final int characterRange;
    private TrieNode root;
    private volatile TrieNode builtRoot;

    /** Creates an automaton supporting characters in {@code [0, 256)}. */
    public AhoCorasickAutomaton() {
        this(DEFAULT_CHARACTER_RANGE);
    }

    /**
     * Creates an automaton supporting characters in {@code [0, characterRange)}.
     *
     * @param characterRange alphabet size; must be in {@code [1, 65536]}.
     * @throws IllegalArgumentException if {@code characterRange} is outside {@code [1, 65536]}.
     */
    public AhoCorasickAutomaton(final int characterRange) {
        validateCharacterRange(characterRange);
        this.characterRange = characterRange;
    }

    static void validateCharacterRange(final int characterRange) {
        if (characterRange <= 0 || characterRange > MAX_CHARACTER_RANGE) {
            throw new IllegalArgumentException(
                    "characterRange must be in [1, " + MAX_CHARACTER_RANGE + "], got " + characterRange);
        }
    }

    /** Discards the trie and compiled DFA, returning this automaton to the uninitialized state. */
    public void clear() {
        builtRoot = null;
        root = null;
    }

    /** Initializes a fresh empty trie, discarding any previously built automaton. */
    public void init() {
        builtRoot = null;
        final TrieNode newRoot = new TrieNode(characterRange, null);
        newRoot.fail = newRoot;
        // Before build(), edges pointing back to root denote absent trie transitions.
        Arrays.fill(newRoot.next, newRoot);
        root = newRoot;
    }

    /**
     * Adds all character sequences in {@code stringArray} to the trie.
     *
     * @param stringArray keywords to insert; neither the array nor its elements may be {@code null}.
     */
    public void add(final CharSequence[] stringArray) {
        Objects.requireNonNull(stringArray, "stringArray must not be null");
        ensureMutable();
        for (final CharSequence charSequence : stringArray) {
            add(charSequence);
        }
    }

    /**
     * Adds a single character sequence to the trie.
     *
     * @param charSequence keyword to insert; must not be {@code null}.
     * @throws IllegalStateException if {@link #init()} has not been called or {@link #build()} already ran.
     * @throws IllegalArgumentException if any character code unit is {@code >= characterRange}.
     */
    public void add(final CharSequence charSequence) {
        Objects.requireNonNull(charSequence, "charSequence must not be null");
        ensureMutable();
        // Validate before mutating so a rejected keyword leaves no partial prefix nodes behind.
        for (int i = 0; i < charSequence.length(); ++i) {
            final char ch = charSequence.charAt(i);
            if (ch >= characterRange) {
                throw new IllegalArgumentException(String.format(Locale.ROOT,
                        "Character '%s' (U+%04X) is outside supported range [0, %d)",
                        ch, (int) ch, characterRange));
            }
        }
        TrieNode current = root;
        for (int i = 0; i < charSequence.length(); ++i) {
            final int codeUnit = charSequence.charAt(i);
            if (current.next[codeUnit] == root) {
                current.next[codeUnit] = new TrieNode(characterRange, root);
            }
            current = current.next[codeUnit];
        }
        current.isEnd = true;
    }

    /**
     * Compiles failure links and full DFA transitions via breadth-first search.
     * Calling {@code build()} again on an already-built automaton is a safe no-op.
     *
     * @throws IllegalStateException if {@link #init()} has not been called.
     */
    public void build() {
        final TrieNode start = root;
        if (start == null) {
            throw new IllegalStateException("Automaton is not initialized; call init() before build().");
        }
        if (builtRoot != null) {
            return;
        }
        final Queue<TrieNode> queue = new ArrayDeque<>();
        queue.add(start);
        while (!queue.isEmpty()) {
            final TrieNode current = queue.poll();
            for (int i = 0; i < characterRange; ++i) {
                final TrieNode child = current.next[i];
                if (child != start) {
                    queue.add(child);
                    if (current != start) {
                        // Direct child to the longest proper suffix present in the trie.
                        child.fail = current.fail.next[i];
                        // Fold suffix-match flags so contains() never has to walk fail links.
                        child.isEnd = child.isEnd || child.fail.isEnd;
                    }
                } else {
                    // Replace missing trie edges with the precomputed fallback transition.
                    current.next[i] = current.fail.next[i];
                }
            }
        }
        builtRoot = start;
    }

    /**
     * Returns whether {@code charSequence} contains at least one inserted keyword.
     *
     * <p>Characters with code unit {@code >= characterRange} cannot appear in any inserted keyword,
     * so encountering one resets the automaton to the start state instead of throwing.
     *
     * @param charSequence text to scan, or {@code null}.
     * @return {@code false} if {@code charSequence} is {@code null}; otherwise {@code true} if any
     *     inserted keyword occurs as a contiguous substring (including {@code ""} when added).
     * @throws IllegalStateException if {@code charSequence} is non-null and the automaton is not built.
     */
    public boolean contains(final CharSequence charSequence) {
        if (charSequence == null) {
            return false;
        }
        final TrieNode snapshotRoot = builtRoot;
        if (snapshotRoot == null) {
            throw new IllegalStateException(
                    "Automaton is not built; call init(), add(...), and build() before contains().");
        }
        TrieNode current = snapshotRoot;
        // Check before the loop so an empty keyword ("") matches immediately, including on "".
        if (current.isEnd) {
            return true;
        }
        for (int i = 0; i < charSequence.length(); ++i) {
            final int codeUnit = charSequence.charAt(i);
            if (codeUnit >= characterRange) {
                current = snapshotRoot;
                continue;
            }
            current = current.next[codeUnit];
            if (current.isEnd) {
                return true;
            }
        }
        return false;
    }

    private void ensureMutable() {
        if (root == null) {
            throw new IllegalStateException("Automaton is not initialized; call init() first.");
        }
        if (builtRoot != null) {
            throw new IllegalStateException("Automaton is already built; call init() before adding keywords.");
        }
    }

    private static final class TrieNode {

        private boolean isEnd;
        private TrieNode fail;
        private final TrieNode[] next;

        private TrieNode(final int characterRange, final TrieNode defaultNext) {
            this.fail = defaultNext;
            this.next = new TrieNode[characterRange];
            if (defaultNext != null) {
                Arrays.fill(this.next, defaultNext);
            }
        }
    }
}

# Aho-Corasick Walkthrough

This walkthrough traces [AhoCorasickAutomaton.java](../src/main/java/com/zhixiangli/keywordsearch/AhoCorasickAutomaton.java) line by line on concrete inputs. You can follow the three construction steps, inspect the Mermaid trie and failure-link diagrams, and verify each single-character scan transition by hand.

## Three Functions in One Table

Classical Aho-Corasick builds three functions over a keyword set:

1. **Goto:** trie edges for valid keyword prefixes.
2. **Fail:** a pointer from each state to the longest proper suffix of that state that also exists in the trie.
3. **Output:** the keywords ending at a state, including shorter keywords matched via suffix links.

`AhoCorasickAutomaton` compiles goto and fail into a single fixed-size `TrieNode[characterRange]` array per state (default `256`, covering UTF-16 code units `0` through `255`) and folds output into a boolean `isEnd` flag. During `contains`, the loop executes one array lookup and one boolean check per character instead of walking failure pointers at runtime.

## Example 1: Disjoint Keywords

Start with the README keyword set `{"a", "bc", "def"}` and scan `"bobcome"`.

### Trie Construction

Calling `init()` allocates `s0` (the root state representing the empty prefix `""`), sets `s0.fail = s0`, and fills every entry of `s0.next` with `s0`. Before `build()` runs, an edge pointing back to `s0` acts as the sentinel for an absent trie edge.

Calling `add("a")`, `add("bc")`, and `add("def")` inserts nodes in order and sets `isEnd = true` at the final state of each keyword (`s1`, `s3`, `s6`). Every new node starts with `fail = s0` and all `next` slots pointing to `s0`.

```mermaid
flowchart LR
    classDef accept stroke-width:3px

    s0(("s0: root"))
    s1(("s1: a *"))
    s2(("s2: b"))
    s3(("s3: bc *"))
    s4(("s4: d"))
    s5(("s5: de"))
    s6(("s6: def *"))

    s0 -->|"a"| s1
    s0 -->|"b"| s2
    s2 -->|"c"| s3
    s0 -->|"d"| s4
    s4 -->|"e"| s5
    s5 -->|"f"| s6

    s1 -.->|"fail"| s0
    s2 -.->|"fail"| s0
    s3 -.->|"fail"| s0
    s4 -.->|"fail"| s0
    s5 -.->|"fail"| s0
    s6 -.->|"fail"| s0

    class s1,s3,s6 accept
```

Solid arrows show trie (`goto`) edges. Dashed arrows show failure links. An asterisk and thick border mark states with `isEnd = true`.

### Failure Links and DFA Completion

`build()` runs breadth-first search (BFS) starting from `s0`. Because `{"a", "bc", "def"}` share no overlapping letters between prefixes and suffixes, every state fails back to `s0`. Even so, DFA completion still updates the missing slots of `next[]` on each non-root node: for every absent character `i`, `current.next[i] = current.fail.next[i]`.

| Pop order | State | Prefix | `fail` | `isEnd` | Non-root `next` transitions after `build()` |
| --- | --- | --- | --- | --- | --- |
| 1 | `s0` | `""` | `s0` | `false` | `a -> s1`, `b -> s2`, `d -> s4` |
| 2 | `s1` | `"a"` | `s0` | `true` | `a -> s1`, `b -> s2`, `d -> s4` |
| 3 | `s2` | `"b"` | `s0` | `false` | `a -> s1`, `b -> s2`, `c -> s3`, `d -> s4` |
| 4 | `s4` | `"d"` | `s0` | `false` | `a -> s1`, `b -> s2`, `d -> s4`, `e -> s5` |
| 5 | `s3` | `"bc"` | `s0` | `true` | `a -> s1`, `b -> s2`, `d -> s4` |
| 6 | `s5` | `"de"` | `s0` | `false` | `a -> s1`, `b -> s2`, `d -> s4`, `f -> s6` |
| 7 | `s6` | `"def"` | `s0` | `true` | `a -> s1`, `b -> s2`, `d -> s4` |

Notice the guard `if (current != start)` in `build()`. Depth-1 nodes (`s1`, `s2`, `s4`) already have `fail = s0` from allocation. Evaluating `s0.fail.next['a']` for `s1` would point `s1.fail` back to `s1` itself.

Every other character not listed in the table transitions to `s0`.

### Scan Trace on `"bobcome"`

`contains("bobcome")` starts at `s0`. `s0.isEnd` is `false`, so it scans one character at a time:

| Index | `char` | From | Transition | To | Prefix | `isEnd` | Action |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | `b` | `s0` | trie edge | `s2` | `"b"` | `false` | continue |
| 1 | `o` | `s2` | DFA fallback | `s0` | `""` | `false` | continue |
| 2 | `b` | `s0` | trie edge | `s2` | `"b"` | `false` | continue |
| 3 | `c` | `s2` | trie edge | `s3` | `"bc"` | `true` | return `true` |

The remaining characters (`"ome"`) are not read because `contains` stops on the first accepting state.

### Scan Trace on `"bef"` and `"bbcome"`

On `"bef"`, reading `b` moves `s0 -> s2`, reading `e` falls back `s2 -> s0`, and reading `f` stays at `s0 -> s0`. The loop ends and returns `false`.

On `"bbcome"`, the prefilled DFA edge removes a retry step:

| Index | `char` | From | Transition | To | Prefix | `isEnd` | Action |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | `b` | `s0` | trie edge | `s2` | `"b"` | `false` | continue |
| 1 | `b` | `s2` | DFA fallback (`s0.next['b']`) | `s2` | `"b"` | `false` | continue |
| 2 | `c` | `s2` | trie edge | `s3` | `"bc"` | `true` | return `true` |

At index 1, `s2` has no trie child for `b`, yet `s2.next['b']` jumps straight back to `s2` because `s2.fail.next['b'] = s0.next['b'] = s2`.

## Example 2: Non-Root Failure Links

Insert `{"he", "she", "hers", "his"}` to see failure links that land on internal states rather than the root.

```mermaid
flowchart LR
    classDef accept stroke-width:3px

    s0(("s0: root"))
    s1(("s1: h"))
    s2(("s2: he *"))
    s3(("s3: s"))
    s4(("s4: sh"))
    s5(("s5: she *"))
    s6(("s6: her"))
    s7(("s7: hers *"))
    s8(("s8: hi"))
    s9(("s9: his *"))

    s0 -->|"h"| s1
    s1 -->|"e"| s2
    s2 -->|"r"| s6
    s6 -->|"s"| s7
    s1 -->|"i"| s8
    s8 -->|"s"| s9
    s0 -->|"s"| s3
    s3 -->|"h"| s4
    s4 -->|"e"| s5

    s4 -.->|"fail"| s1
    s5 -.->|"fail"| s2
    s7 -.->|"fail"| s3
    s9 -.->|"fail"| s3

    class s2,s5,s7,s9 accept
```

To keep the diagram readable, dashed arrows omit failure links that point back to `s0` (`s1`, `s2`, `s3`, `s6`, `s8`).

### Non-Root Failure Links from BFS

| State | Prefix | Parent `current` | Edge | Formula `current.fail.next[edge]` | `fail` |
| --- | --- | --- | --- | --- | --- |
| `s4` | `"sh"` | `s3` (`fail = s0`) | `h` | `s0.next['h']` | `s1` (`"h"`) |
| `s9` | `"his"` | `s8` (`fail = s0`) | `s` | `s0.next['s']` | `s3` (`"s"`) |
| `s5` | `"she"` | `s4` (`fail = s1`) | `e` | `s1.next['e']` | `s2` (`"he"`) |
| `s7` | `"hers"` | `s6` (`fail = s0`) | `s` | `s0.next['s']` | `s3` (`"s"`) |

Because BFS visits states in non-decreasing depth order, `current.fail` is strictly shallower than `current` (for any non-root `current`). When `build()` pops `s4`, `s1.next[]` is already a complete DFA row, so `s4` copies `s4.next['i'] = s1.next['i'] = s8` without chasing a chain of pointers.

### Scan Trace on `"ashis"`

| Index | `char` | From | Transition | To | Prefix | `isEnd` | Action |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | `a` | `s0` | DFA fallback | `s0` | `""` | `false` | continue |
| 1 | `s` | `s0` | trie edge | `s3` | `"s"` | `false` | continue |
| 2 | `h` | `s3` | trie edge | `s4` | `"sh"` | `false` | continue |
| 3 | `i` | `s4` | DFA fallback (`s1.next['i']`) | `s8` | `"hi"` | `false` | continue |
| 4 | `s` | `s8` | trie edge | `s9` | `"his"` | `true` | return `true` |

At index 3, `"shi"` fails to extend `"sh"` toward `"she"`, but the prefilled DFA edge `s4.next['i']` moves straight to `s8` (`"hi"`), preserving the `h` already seen at index 2. On `"ushers"`, `contains` follows trie edges `s0 -> s3 -> s4 -> s5` after skipping `u` and returns `true` at index 3 (`"she"`).

## Example 3: Suffix-Match Folding

Consider `{"abcd", "bc"}` on `"abc"`. State `s3` (`"abc"`) is not the end of `"abcd"`, yet the input `"abc"` contains the shorter keyword `"bc"`.

```mermaid
flowchart LR
    classDef accept stroke-width:3px

    s0(("s0: root"))
    s1(("s1: a"))
    s2(("s2: ab"))
    s3(("s3: abc *"))
    s4(("s4: abcd *"))
    s5(("s5: b"))
    s6(("s6: bc *"))

    s0 -->|"a"| s1
    s1 -->|"b"| s2
    s2 -->|"c"| s3
    s3 -->|"d"| s4
    s0 -->|"b"| s5
    s5 -->|"c"| s6

    s2 -.->|"fail"| s5
    s3 -.->|"fail"| s6

    class s3,s4,s6 accept
```

Failure links back to `s0` (`s1`, `s4`, `s5`, `s6`) are omitted for clarity.

When `build()` pops `s2` (`"ab"`, `fail = s5`) and visits child `s3` (`"abc"`):

1. `s3.fail = s5.next['c'] = s6` (`"bc"`).
2. `s3.isEnd = s3.isEnd || s6.isEnd` changes `s3.isEnd` from `false` to `true`.

Because of that single line, scanning `"abc"` (`s0 -> s1 -> s2 -> s3`) returns `true` at `s3` without inspecting `s3.fail` during `contains`.

## Edge Cases and Alphabet Tradeoff

- **Empty keyword:** Inserting `""` sets `root.isEnd = true`. `contains` checks `current.isEnd` before the character loop, so it returns `true` immediately for any non-null input (including `""`) and `false` for `null`.
- **Out-of-range characters:** Passing a character with code unit `>= characterRange` to `add` throws `IllegalArgumentException` before creating any trie nodes. Encountering one during `contains` resets `current` back to `root`, because no indexed keyword can span that character.
- **Dense array vs. sparse map:** Every `TrieNode` holds a `TrieNode[characterRange]` array. For ASCII or ISO-8859-1 (`characterRange = 256`), lookups are a single indexed load with low overhead. For large Unicode or CJK dictionaries (`characterRange = 65536`), a sparse `Map<Character, TrieNode>` avoids allocating 65,536 slots per node at the cost of slower lookups.

# Go Semantics (Effective Go)

Source: https://go.dev/doc/effective_go. Written for early Go (no generics/modules); where it conflicts with the current spec or tooling, prefer those.

## Formatting

- Run `gofmt` on all Go code. Don't hand-align or fight its output.
- Tabs for indentation. No line-length limit; wrap long lines with one extra tab.
- No parentheses around `if`/`for`/`switch` conditions; braces always required.
- Opening brace never on its own line (semicolon insertion).

## Naming

**Packages**
- Short, lowercase, single word. No underscores or mixedCaps.
- Package name = directory base (`encoding/base64` → `base64`).
- No dot imports outside tests.
- Don't repeat package name in exports: `bufio.Reader`, not `bufio.BufReader`.
- Constructor named `New` when the package's main type is its only export.

**Getters/setters**
- No `Get` prefix: field `owner` → `Owner()`; setter `SetOwner()`.

**Interfaces**
- One-method interfaces: method name + `-er` (`Reader`, `Formatter`).
- Don't reuse canonical names (`Read`, `Write`, `Close`, `String`) unless signature and meaning match. `String()`, not `ToString()`.

**MixedCaps**
- `MixedCaps`/`mixedCaps`, never underscores. Capitalized = exported.

## Doc comments

- Prefer `//`. Comment directly above top-level exported declarations, no blank line, starting with the declared name.
- Doc comments on exports are the exception to the minimal-comments rule — they document API, not narrate code.

## Control structures

- `if err := f(); err != nil { ... }` for scoped locals.
- Return early on errors; keep success path unindented. Drop `else` after `return`/`break`/`continue`.
- `for` is the only loop; use `range` over slices, maps, strings (yields runes), channels. `_` for unused values.
- Tagless `switch { case cond: }` instead of long if-else chains. No implicit fallthrough; comma-list multiple values.
- Labeled `break`/`continue` to exit outer loops from inside `switch`.
- Type switch: `switch v := x.(type)`.

## Functions

- Return `(T, error)`, error last. No in-band sentinel values like -1.
- Named results only when names document meaning; bare `return` only in short functions.
- `defer` resource release right after acquisition (`defer f.Close()`, `defer mu.Unlock()`). LIFO order; args evaluated at defer time — use a closure for late values.

## Data

- `new(T)` → zeroed `*T`. `make` only for slices, maps, channels.
- Design types so the zero value is usable.
- `&T{field: v}` to allocate + initialize; returning address of a local is safe.
- Slices share backing arrays; always `s = append(s, x)`; `append(s, t...)`; `copy(dst, src)`.
- Maps: comma-ok `v, ok := m[k]`; `delete` safe on missing keys; `map[T]bool` for sets; never rely on iteration order.
- Arrays are values (copied); prefer slices.

## Methods

- Pointer receiver if method mutates or struct is large; value receiver for small read-only types.
- Be consistent: if any method uses a pointer receiver, all should.
- `String()` with value receiver if values get printed; avoid recursion (convert to base type, not `Sprintf("%s", m)`).

## Interfaces & embedding

- Implicit satisfaction. Keep interfaces small (1–2 methods).
- Accept interfaces, return concrete types (unless the type exists only to implement an interface — then export just the interface).
- Comma-ok type assertions: `s, ok := v.(string)`.
- Compose by embedding: `type ReadWriter interface { Reader; Writer }`. Embed structs to promote methods.
- Compile-time check: `var _ json.Marshaler = (*RawMessage)(nil)`.
- Never discard errors with `_`. `import _ "pkg"` only for side effects.

## Errors

- Check every error. Strings lowercase, no punctuation, prefixed with operation/package when useful (`image: unknown format`).
- Wrap with context preserving the original: `fmt.Errorf("load user %d: %w", id, err)`; inspect with `errors.Is` / `errors.As`.
- Custom error types when callers need structured fields.
- No `panic` for ordinary errors. Panic only for unrecoverable init or impossible states; libraries never panic on bad input.
- `recover` only in deferred funcs, at goroutine/request boundaries; convert internal panics to errors at exported boundary; re-panic unexpected values.

## Concurrency

- Share memory by communicating — pass ownership via channels. Use a mutex for simple shared state.
- Every goroutine must have an exit path (`context.Context` / done channel). No leaks.
- Unbuffered sends block until received; buffered block when full. Close channels from sender only; `for v := range ch`.
- Bound concurrency with a buffered-channel semaphore or a fixed worker pool, not one goroutine per request.
- `select` with `default` for non-blocking ops.
- Pre-Go 1.22 loop vars were shared across iterations; in older code shadow them (`req := req`).

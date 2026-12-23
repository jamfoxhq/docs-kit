---
title: API
description: "The functions an actor calls, as a reference generator writes them."
---

## `Timer::set`

```rust
pub fn set(&mut self, at: Instant, tag: &str) -> Result<(), TimerError>
```

```ts
export function set(at: number, tag: string): Promise<void>;
```

| Argument | Type      | What it is                     |
| -------- | --------- | ------------------------------ |
| `at`     | `Instant` | When the timer fires           |
| `tag`    | `&str`    | Names the timer in its handler |

- Errors:
  - `TimerError::Past`, when `at` has gone.
  - `TimerError::Full`, when the actor has too many timers.

<details>
<summary>An example</summary>

```rust
ctx.timers().set(now + Duration::from_secs(5), "turn")?;
```

</details>

A fence keeps what looks like a directive or a link as it is:

```text
:::note
Not a directive, and [not a link](/nowhere/).
:::
```

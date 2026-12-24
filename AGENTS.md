# Papercut

A Minecraft server written in Blood (`package.blood` + `.blood` files).

- `blood guide` prints the syntax and core rules, `blood guide std` the standard library signatures,
  `blood guide list` all topics.
- Run `blood check` and `blood lint` after edits.

## Comments

Comments are the exception, not the default. Write code that does not need them:
clear names, small functions, explicit types.

Only add a comment when it carries context the code cannot:

- a non-obvious _why_: a workaround, an accepted trade-off, an ordering constraint, a bug it avoids;
- a pointer to something outside the file;
- a deliberate seam or TODO with the milestone that closes it.

Do not restate signatures, narrate the next line, describe history or justify the expected choice.
Two lines is usually enough; longer explanations belong in `docs/`.

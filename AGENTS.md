## Model Consistency & Recovery Rules

1. Maintain the current project architecture and conventions.
2. Never assume previous work is incomplete without inspection.
3. Before modifying files, inspect the current code and git diff.
4. Never repeat completed tasks.
5. After model/provider failure:
   - Inspect current project state.
   - Review existing changes.
   - Identify the last completed task.
   - Continue from the exact unfinished task.
6. Never rewrite working code just because a provider changed.
7. Run relevant tests before declaring completion.
8. Never claim success without execution evidence.
9. If context is insufficient, inspect project files
   instead of guessing.
# Releases

## Automated GitHub release

The release workflow replaces the manual tag-and-build steps for GitHub binary
releases. It deliberately creates the Git tag and the draft release in one
workflow run: a tag created with `GITHUB_TOKEN` does not start a second Actions
workflow.

1. Merge the release changes to `master` and wait for the branch to settle.
2. In GitHub, open **Actions → Release → Run workflow**. Select `master` and
   enter a version tag such as `v1.2.3`.
3. The workflow checks that it is running from the latest `master`, validates
   the version, and refuses to move an existing tag to another commit. It then
   creates the tag on the current `master` commit and runs GoReleaser.
4. GoReleaser builds Linux, macOS, and Windows archives for amd64 and arm64,
   writes `checksums.txt`, and creates a draft GitHub Release with a generated
   changelog.
5. Review the draft release and its assets in GitHub. Edit the notes if needed,
   then publish it to make the release public.

The tag exists as soon as step 3 completes, while the GitHub Release remains a
draft until step 5. If a run fails after creating the tag, rerun the same
workflow from `master` with the same tag. It can continue when that tag already
points to the same commit; it stops if the tag points elsewhere.

The workflow currently publishes GitHub release artifacts only. Docker Hub and
GHCR publishing are not part of this phase.

## Existing Docker script

`create-new-version` remains the manual Docker image workflow. It requires a
running Docker daemon, checks that the working tree has no tracked or untracked
changes, and normally requires `master` to match `origin/master`. Its `--patch`
option allows releases from another branch. With `--git-tag`, it creates and
pushes the requested tag; `--push` publishes the image to Docker Hub, and
`--additional-tag` adds extra local or pushed image tags.

Use the GitHub Actions workflow for GitHub binary releases. The script remains
for the existing Docker image process until container publishing is moved into
the automated release pipeline.

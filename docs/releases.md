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

## Container images

Publishing the release (step 5) starts the **Container images** workflow. It
checks out the release tag, builds images for `linux/amd64` and `linux/arm64`,
and pushes them to Docker Hub as `baelish/alive` and to GHCR as
`ghcr.io/baelish/alive`, with these tags:

- `v1.2.3`, the release tag, matching the names of earlier images
- `1.2.3` and `1.2`
- `latest`, unless the release is marked as a pre-release

The job runs in the `release` environment, which holds a variable
`DOCKERHUB_USERNAME` and a secret `DOCKERHUB_TOKEN`: a Docker Hub access token
with read and write access, from Docker Hub's **Account settings → Personal
access tokens**. Set the environment's deployment branches and tags to
**Selected branches and tags** with branch `master` (manual runs) and tag `v*`
(published releases); with **Protected branches only**, runs started by
publishing a release are refused. Adding yourself as a required reviewer
makes each image build wait for your approval before it can use the token.

GHCR uses the workflow's own token, so the environment does not gate it: any
workflow in this repository could push to `ghcr.io/baelish/alive`. Keep write
access to the repository limited to people you trust.

To build images for a release that already exists, or to retry a failed run,
open **Actions → Container images → Run workflow** and enter the tag. Tick
**latest** only if that release should become `latest`.

The first push to GHCR creates the package as private. To let anyone pull it,
open the package on GitHub, then **Package settings → Change visibility →
Public**.

## Docker script

`create-new-version` still builds and pushes images by hand. It requires a
running Docker daemon, checks that the working tree has no tracked or untracked
changes, and normally requires `master` to match `origin/master`. Its `--patch`
option allows releases from another branch. With `--git-tag`, it creates and
pushes the requested tag; `--push` publishes the image to Docker Hub, and
`--additional-tag` adds extra local or pushed image tags.

Releases no longer need it: publishing a GitHub release builds and pushes the
images. Keep it for local builds or one-off images.

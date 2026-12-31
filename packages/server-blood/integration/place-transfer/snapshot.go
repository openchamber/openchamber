package transfer

import (
	"context"
	"fmt"
	"strconv"
	"strings"
)

// ExecInside must revalidate the Place and execute only inside the same
// inspected container. It bounds stdout while reading and reaps on cancellation.
type ExecInside func(context.Context, Binding, []string, []byte, int) ([]byte, error)

// Copy tracked entries without their stat cache. A byte copy gets a newer
// timestamp, so Git can mistake a same-tick, same-size edit for a clean file.
// Starting with an empty index alone would omit tracked files now ignored.
const snapshotScript = `PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
export PATH
exec 3>&1 >/dev/null
{
  cd "$1" || exit 1
  head=$(git rev-parse --verify "HEAD^{commit}") || exit 1
  index=$(git rev-parse --git-path index) || exit 1
  scratch=$(mktemp -d "$index.openchamber.XXXXXXXX") || exit 1
  trap 'rm -f -- "$scratch/entries" "$scratch/index" "$scratch/index.lock"; rmdir -- "$scratch"' EXIT
  git --no-optional-locks ls-files --stage -z > "$scratch/entries" || exit 1
  GIT_INDEX_FILE="$scratch/index"
  export GIT_INDEX_FILE
  git -c core.splitIndex=false update-index -z --index-info < "$scratch/entries" || exit 1
  conflicts=$(git ls-files --unmerged) || exit 1
  [ -z "$conflicts" ] || exit 1
  git -c core.splitIndex=false add --all || exit 1
  tree=$(git -c core.splitIndex=false write-tree) || exit 1
  result=$head
  if [ "$tree" != "$(git rev-parse "$head^{tree}")" ]; then
    result=$(GIT_AUTHOR_NAME=OpenChamber GIT_AUTHOR_EMAIL=spaces@openchamber.invalid GIT_COMMITTER_NAME=OpenChamber GIT_COMMITTER_EMAIL=spaces@openchamber.invalid git commit-tree --no-gpg-sign "$tree" -p "$head" -m 'openchamber: uncommitted changes from the space') || exit 1
  fi
  git update-ref refs/openchamber/result "$result" || exit 1
} 3>&-
printf '%s\n' "$result" >&3`

// SnapshotFromExec uses a fixed script to copy the index inside the space.
// The reported commit is untrusted. Only the quarantine can admit its objects.
func SnapshotFromExec(exec ExecInside) func(context.Context, Binding, int) (string, []byte, error) {
	return func(ctx context.Context, b Binding, limit int) (string, []byte, error) {
		if exec == nil || !oid.MatchString(b.Start) || limit <= 0 || limit > maxPack {
			return "", nil, invalid
		}
		report, e := exec(ctx, b, []string{"/usr/bin/timeout", "-s", "KILL", "305", "/bin/sh", "-c", snapshotScript, "sh", b.Workspace}, nil, 65)
		id := strings.TrimSuffix(string(report), "\n")
		if e != nil || !oid.MatchString(id) || len(id) != len(b.Start) {
			return "", nil, invalid
		}
		revisions := []byte(fmt.Sprintf("%s\n^%s\n", id, b.Start))
		pack, e := exec(ctx, b, []string{"/usr/bin/timeout", "-s", "KILL", strconv.Itoa((b.Timeout+999)/1000 + 5), "/usr/bin/git", "-C", b.Workspace, "pack-objects", "--stdout", "--revs", "--threads=1"}, revisions, limit)
		if e != nil || len(pack) > limit {
			return "", nil, invalid
		}
		return id, pack, nil
	}
}

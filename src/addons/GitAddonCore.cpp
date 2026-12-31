#include "GitAddonAPI.h"
#include <git2/sys/errors.h>

#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstring>
#include <deque>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <map>
#include <set>
#include <sstream>
#include <stdexcept>
#include <thread>
#include <vector>

namespace GitAddonAPI
{
    // ---------------------------------------------------------------------------
    // JSON helpers & common utilities
    // ---------------------------------------------------------------------------
    std::string JsonBuilder::Escape(const std::string &value)
    {
        static const char *hex = "0123456789abcdef";
        std::string out;
        out.reserve(value.size() + 8);
        for (unsigned char ch : value) {
            switch (ch) {
                case '\\': out += "\\\\"; break;
                case '"':  out += "\\\""; break;
                case '\n': out += "\\n"; break;
                case '\r': out += "\\r"; break;
                case '\t': out += "\\t"; break;
                case '\b': out += "\\b"; break;
                case '\f': out += "\\f"; break;
                default:
                    if (ch < 0x20) {
                        out += "\\u00";
                        out += hex[(ch >> 4) & 0xf];
                        out += hex[ch & 0xf];
                    } else {
                        out += static_cast<char>(ch);
                    }
                    break;
            }
        }
        return out;
    }

    void JsonBuilder::Comma()
    {
        if (first_.empty()) {
            return;
        }
        if (!first_.back()) {
            out_ += ',';
        }
        first_.back() = false;
    }

    void JsonBuilder::BeginObject() { Comma(); out_ += '{'; first_.push_back(true); }
    void JsonBuilder::EndObject()   { out_ += '}'; first_.pop_back(); }
    void JsonBuilder::BeginArray()  { Comma(); out_ += '['; first_.push_back(true); }
    void JsonBuilder::EndArray()    { out_ += ']'; first_.pop_back(); }

    void JsonBuilder::Key(const char *key)
    {
        Comma();
        out_ += '"';
        out_ += Escape(key);
        out_ += "\":";
        first_.back() = true; // suppress comma before the value
    }

    void JsonBuilder::Str(const std::string &value)
    {
        Comma();
        out_ += '"';
        out_ += Escape(value);
        out_ += '"';
    }

    void JsonBuilder::Num(long long value)
    {
        Comma();
        out_ += std::to_string(value);
    }

    void JsonBuilder::Bool(bool value)
    {
        Comma();
        out_ += value ? "true" : "false";
    }

    void JsonBuilder::Null()
    {
        Comma();
        out_ += "null";
    }

    void JsonBuilder::Pair(const char *key, const std::string &value)
    {
        Key(key);
        Str(value);
    }

    void JsonBuilder::PairNum(const char *key, long long value)
    {
        Key(key);
        Num(value);
    }

    void JsonBuilder::PairBool(const char *key, bool value)
    {
        Key(key);
        Bool(value);
    }

    void Check(int error, const char *context)
    {
        if (error < 0) {
            throw std::runtime_error(LastGitError(context));
        }
    }

    std::string LastGitError(const char *context)
    {
        const git_error *e = git_error_last();
        std::string message =
            (e && e->message && *e->message && std::string(e->message) != "no error")
                ? e->message
                : "no detailed error reported by libgit2";
        return std::string(context) + ": " + message;
    }

    std::string OidToString(const git_oid *oid)
    {
        if (!oid) {
            return "";
        }
        char buf[GIT_OID_HEXSZ + 1] = {0};
        git_oid_tostr(buf, sizeof(buf), oid);
        return buf;
    }

    std::string HeadBranchName(git_repository *repo)
    {
        git_reference *head = nullptr;
        if (git_repository_head(&head, repo) != 0) {
            return "";
        }
        const char *name = nullptr;
        std::string result;
        if (git_branch_name(&name, head) == 0 && name) {
            result = name;
        }
        git_reference_free(head);
        return result;
    }

    std::string DefaultRemoteName(git_repository *repo)
    {
        git_strarray remotes = {nullptr, 0};
        if (git_remote_list(&remotes, repo) != 0) {
            return "origin";
        }
        std::string result = "origin";
        for (size_t i = 0; i < remotes.count; ++i) {
            if (std::string(remotes.strings[i]) == "origin") {
                result = "origin";
                break;
            }
            if (i == 0 && remotes.strings[i]) {
                result = remotes.strings[i];
            }
        }
        git_strarray_dispose(&remotes);
        return result;
    }

    constexpr unsigned int kIndexStatusMask =
        GIT_STATUS_INDEX_NEW | GIT_STATUS_INDEX_MODIFIED | GIT_STATUS_INDEX_DELETED |
        GIT_STATUS_INDEX_RENAMED | GIT_STATUS_INDEX_TYPECHANGE;
    constexpr unsigned int kWorkdirStatusMask =
        GIT_STATUS_WT_NEW | GIT_STATUS_WT_MODIFIED | GIT_STATUS_WT_DELETED |
        GIT_STATUS_WT_RENAMED | GIT_STATUS_WT_TYPECHANGE | GIT_STATUS_WT_UNREADABLE;

    struct PathSpec
    {
        std::vector<std::vector<char>> storage;
        std::vector<char *> pointers;
        git_strarray array = {nullptr, 0};

        explicit PathSpec(const std::vector<std::string> &paths)
        {
            if (paths.empty()) {
                return;
            }
            storage.reserve(paths.size());
            pointers.reserve(paths.size());
            for (const auto &path : paths) {
                storage.emplace_back(path.begin(), path.end());
                storage.back().push_back('\0');
                pointers.push_back(storage.back().data());
            }
            array.strings = pointers.data();
            array.count = pointers.size();
        }
    };

    static void AppendSignatureScalar(JsonBuilder &json, const char *key, const git_signature *sig)
    {
        json.Key(key);
        json.BeginObject();
        json.Pair("name", sig ? (sig->name ? sig->name : "") : "");
        json.Pair("email", sig ? (sig->email ? sig->email : "") : "");
        json.PairNum("time", sig ? static_cast<long long>(sig->when.time) : 0);
        json.EndObject();
    }

    static int FillSignature(git_signature **out, git_repository *repo,
                             const std::string &name, const std::string &email)
    {
        if (!name.empty() && !email.empty()) {
            return git_signature_now(out, name.c_str(), email.c_str());
        }
        if (git_signature_default(out, repo) == 0) {
            return 0;
        }
        return git_signature_now(out, "eGitUI", "dev@egitui.local");
    }

    // ---------------------------------------------------------------------------
    // Repository manager
    // ---------------------------------------------------------------------------
    GitRepositoryManager &GetRepositoryManager()
    {
        static GitRepositoryManager manager;
        return manager;
    }

    int GitRepositoryManager::Open(const std::string &path)
    {
        git_repository *repo = nullptr;
        Check(git_repository_open(&repo, path.c_str()), "Unable to open repository");
        std::lock_guard<std::mutex> lock(mutex_);
        int id = nextRepoId_++;
        repositories_[id] = {repo, path};
        return id;
    }

    git_repository *GitRepositoryManager::Get(int repoId) const
    {
        std::lock_guard<std::mutex> lock(mutex_);
        auto it = repositories_.find(repoId);
        return it == repositories_.end() ? nullptr : it->second.first;
    }

    std::string GitRepositoryManager::Path(int repoId) const
    {
        std::lock_guard<std::mutex> lock(mutex_);
        auto it = repositories_.find(repoId);
        return it == repositories_.end() ? "" : it->second.second;
    }

    bool GitRepositoryManager::Close(int repoId)
    {
        std::lock_guard<std::mutex> lock(mutex_);
        auto it = repositories_.find(repoId);
        if (it == repositories_.end()) {
            return false;
        }
        git_repository_free(it->second.first);
        repositories_.erase(it);
        return true;
    }

    static void AppendRemotes(JsonBuilder &json, git_repository *repo, bool asKey)
    {
        if (asKey) {
            json.Key("remotes");
        }
        json.BeginArray();
        git_strarray names = {nullptr, 0};
        if (git_remote_list(&names, repo) == 0) {
            for (size_t i = 0; i < names.count; ++i) {
                git_remote *remote = nullptr;
                if (git_remote_lookup(&remote, repo, names.strings[i]) == 0) {
                    json.BeginObject();
                    json.Pair("name", git_remote_name(remote) ? git_remote_name(remote) : "");
                    json.Pair("url", git_remote_url(remote) ? git_remote_url(remote) : "");
                    const char *pushUrl = git_remote_pushurl(remote);
                    json.Pair("pushUrl", pushUrl ? pushUrl : "");
                    json.EndObject();
                    git_remote_free(remote);
                }
            }
            git_strarray_dispose(&names);
        }
        json.EndArray();
    }

    std::string OpenRepository(const std::string &path)
    {
        int repoId = GetRepositoryManager().Open(path);
        git_repository *repo = GetRepositoryManager().Get(repoId);
        JsonBuilder json;
        json.BeginObject();
        json.PairNum("repoId", repoId);
        json.Pair("path", path);
        json.Pair("headBranch", HeadBranchName(repo));
        json.PairBool("isBare", git_repository_is_bare(repo) == 1);
        AppendRemotes(json, repo, true);
        json.EndObject();
        return json.Take();
    }

    std::string CloseRepository(int repoId)
    {
        return GetRepositoryManager().Close(repoId) ? "true" : "false";
    }

    std::string GetRepositoryInfo(int repoId)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) {
            throw std::runtime_error("Repository not found");
        }
        JsonBuilder json;
        json.BeginObject();
        json.PairNum("repoId", repoId);
        json.Pair("path", GetRepositoryManager().Path(repoId));
        json.Pair("headBranch", HeadBranchName(repo));
        json.PairBool("isBare", git_repository_is_bare(repo) == 1);
        AppendRemotes(json, repo, true);
        json.EndObject();
        return json.Take();
    }

    std::string GetConfig(int repoId)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) {
            throw std::runtime_error("Repository not found");
        }
        git_config *cfg = nullptr;
        std::string name, email;
        if (git_repository_config(&cfg, repo) == 0) {
            const char *value = nullptr;
            if (git_config_get_string(&value, cfg, "user.name") == 0 && value) {
                name = value;
            }
            if (git_config_get_string(&value, cfg, "user.email") == 0 && value) {
                email = value;
            }
            git_config_free(cfg);
        }
        JsonBuilder json;
        json.BeginObject();
        json.Pair("userName", name);
        json.Pair("userEmail", email);
        json.EndObject();
        return json.Take();
    }

    // ---------------------------------------------------------------------------
    // Status, staging, commit
    // ---------------------------------------------------------------------------
    struct StatusEntry
    {
        std::string path;
        unsigned int flags = 0;
    };

    static std::vector<StatusEntry> CollectStatus(git_repository *repo)
    {
        std::vector<StatusEntry> entries;
        git_status_options opts;
        Check(git_status_options_init(&opts, GIT_STATUS_OPTIONS_VERSION), "status init");
        opts.show = GIT_STATUS_SHOW_INDEX_AND_WORKDIR;
        opts.flags = GIT_STATUS_OPT_INCLUDE_UNTRACKED |
                     GIT_STATUS_OPT_RECURSE_UNTRACKED_DIRS |
                     GIT_STATUS_OPT_RENAMES_HEAD_TO_INDEX |
                     GIT_STATUS_OPT_RENAMES_INDEX_TO_WORKDIR |
                     GIT_STATUS_OPT_EXCLUDE_SUBMODULES;

        auto cb = [](const char *path, unsigned int status_flags, void *payload) -> int {
            auto *list = static_cast<std::vector<StatusEntry> *>(payload);
            if (path) {
                list->push_back({path, status_flags});
            }
            return 0;
        };
        Check(git_status_foreach_ext(repo, &opts, cb, &entries), "Unable to read status");
        return entries;
    }

    static const char *StatusLabel(unsigned int flags)
    {
        if (flags & GIT_STATUS_CONFLICTED) return "conflicted";
        if (flags & (GIT_STATUS_INDEX_NEW | GIT_STATUS_WT_NEW)) return "added";
        if (flags & (GIT_STATUS_INDEX_DELETED | GIT_STATUS_WT_DELETED)) return "deleted";
        if (flags & (GIT_STATUS_INDEX_RENAMED | GIT_STATUS_WT_RENAMED)) return "renamed";
        if (flags & (GIT_STATUS_INDEX_TYPECHANGE | GIT_STATUS_WT_TYPECHANGE)) return "typechange";
        if (flags & (GIT_STATUS_INDEX_MODIFIED | GIT_STATUS_WT_MODIFIED)) return "modified";
        return "unknown";
    }

    static void AppendAheadBehind(JsonBuilder &json, git_repository *repo)
    {
        size_t ahead = 0, behind = 0;
        git_reference *head = nullptr;
        if (git_repository_head(&head, repo) == 0) {
            git_reference *upstream = nullptr;
            if (git_branch_upstream(&upstream, head) == 0) {
                git_object *localObj = nullptr, *upObj = nullptr;
                if (git_reference_peel(&localObj, head, GIT_OBJ_COMMIT) == 0 &&
                    git_reference_peel(&upObj, upstream, GIT_OBJ_COMMIT) == 0) {
                    git_graph_ahead_behind(&ahead, &behind, repo,
                                           git_commit_id(reinterpret_cast<git_commit *>(localObj)),
                                           git_commit_id(reinterpret_cast<git_commit *>(upObj)));
                }
                if (localObj) git_object_free(localObj);
                if (upObj) git_object_free(upObj);
                git_reference_free(upstream);
            }
            git_reference_free(head);
        }
        json.PairNum("ahead", static_cast<long long>(ahead));
        json.PairNum("behind", static_cast<long long>(behind));
    }

    std::string GetStatus(int repoId)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) {
            throw std::runtime_error("Repository not found");
        }
        auto entries = CollectStatus(repo);
        int stagedCount = 0, unstagedCount = 0, untrackedCount = 0;
        JsonBuilder json;
        json.BeginObject();
        json.Pair("headBranch", HeadBranchName(repo));
        AppendAheadBehind(json, repo);
        json.Key("files");
        json.BeginArray();
        for (const auto &entry : entries) {
            bool staged = (entry.flags & kIndexStatusMask) != 0;
            bool unstaged = (entry.flags & kWorkdirStatusMask) != 0;
            bool untracked = (entry.flags & GIT_STATUS_WT_NEW) != 0;
            if (staged) ++stagedCount;
            if (unstaged) ++unstagedCount;
            if (untracked) ++untrackedCount;
            json.BeginObject();
            json.Pair("path", entry.path);
            json.Pair("status", StatusLabel(entry.flags));
            json.PairBool("staged", staged);
            json.PairBool("unstaged", unstaged);
            json.PairBool("untracked", untracked);
            json.PairNum("flags", static_cast<long long>(entry.flags));
            json.EndObject();
        }
        json.EndArray();
        json.PairNum("staged", stagedCount);
        json.PairNum("unstaged", unstagedCount);
        json.PairNum("untracked", untrackedCount);
        json.EndObject();
        return json.Take();
    }

    std::string StageFiles(int repoId, const std::vector<std::string> &paths)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) {
            throw std::runtime_error("Repository not found");
        }
        auto entries = CollectStatus(repo);
        git_index *index = nullptr;
        Check(git_repository_index(&index, repo), "Unable to open index");
        int count = 0;
        for (const auto &entry : entries) {
            if (entry.flags & GIT_STATUS_WT_UNREADABLE) continue;
            if (!paths.empty() &&
                std::find(paths.begin(), paths.end(), entry.path) == paths.end()) {
                continue;
            }
            if ((entry.flags & kWorkdirStatusMask) == 0 &&
                (entry.flags & kIndexStatusMask) == 0) {
                continue;
            }
            int err = 0;
            if ((entry.flags & GIT_STATUS_WT_DELETED) && !(entry.flags & GIT_STATUS_WT_NEW)) {
                err = git_index_remove_bypath(index, entry.path.c_str());
                if (err == GIT_ENOTFOUND) err = 0;
            } else {
                err = git_index_add_bypath(index, entry.path.c_str());
            }
            if (err < 0 && err != GIT_ENOTFOUND) {
                git_index_free(index);
                Check(err, ("Unable to stage " + entry.path).c_str());
            }
            ++count;
        }
        Check(git_index_write(index), "Unable to write index");
        git_index_free(index);
        JsonBuilder json;
        json.BeginObject();
        json.PairNum("staged", count);
        json.EndObject();
        return json.Take();
    }

    std::string UnstageFiles(int repoId, const std::vector<std::string> &paths)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) {
            throw std::runtime_error("Repository not found");
        }
        git_index *index = nullptr;
        Check(git_repository_index(&index, repo), "Unable to open index");

        git_tree *headTree = nullptr;
        git_object *headObj = nullptr;
        int headError = git_revparse_single(&headObj, repo, "HEAD^{tree}");
        if (headError == 0) {
            headTree = reinterpret_cast<git_tree *>(headObj);
        } else if (headError != GIT_ENOTFOUND) {
            git_index_free(index);
            Check(headError, "Unable to resolve HEAD tree");
        }

        if (paths.empty()) {
            if (headTree) {
                Check(git_index_read_tree(index, headTree), "Unable to reset index");
            } else {
                Check(git_index_clear(index), "Unable to clear index");
            }
        } else {
            for (const auto &path : paths) {
                git_tree_entry *entry = nullptr;
                if (headTree && git_tree_entry_bypath(&entry, headTree, path.c_str()) == 0) {
                    git_index_entry ie;
                    std::memset(&ie, 0, sizeof(ie));
                    ie.path = path.c_str();
                    ie.id = *git_tree_entry_id(entry);
                    ie.mode = git_tree_entry_filemode(entry);
                    ie.flags = 0;
                    Check(git_index_add(index, &ie), ("Unable to unstage " + path).c_str());
                    git_tree_entry_free(entry);
                } else {
                    int err = git_index_remove_bypath(index, path.c_str());
                    if (err < 0 && err != GIT_ENOTFOUND) {
                        git_index_free(index);
                        if (headTree) git_tree_free(headTree);
                        Check(err, ("Unable to unstage " + path).c_str());
                    }
                }
            }
        }
        Check(git_index_write(index), "Unable to write index");
        git_index_free(index);
        if (headTree) git_tree_free(headTree);

        JsonBuilder json;
        json.BeginObject();
        json.PairNum("unstaged", static_cast<long long>(paths.size()));
        json.EndObject();
        return json.Take();
    }

    std::string DiscardChanges(int repoId, const std::vector<std::string> &paths,
                               bool includeUntracked)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) {
            throw std::runtime_error("Repository not found");
        }
        auto entries = CollectStatus(repo);
        std::vector<std::string> targets = paths;
        if (targets.empty()) {
            for (const auto &entry : entries) {
                if (entry.flags & kWorkdirStatusMask) {
                    targets.push_back(entry.path);
                }
            }
        }
        int discarded = static_cast<int>(targets.size());
        const char *workdir = git_repository_workdir(repo);

        if (paths.empty()) {
            // Hard reset to HEAD clears staged, unstaged and conflicted index entries at once.
            (void)git_repository_state_cleanup(repo);
            git_object *headObj = nullptr;
            Check(git_revparse_single(&headObj, repo, "HEAD"), "Unable to resolve HEAD");
            Check(git_reset(repo, headObj, GIT_RESET_HARD, nullptr), "Unable to discard changes");
            git_object_free(headObj);
            if (includeUntracked && workdir) {
                for (const auto &entry : entries) {
                    if (entry.flags & GIT_STATUS_WT_NEW) {
                        std::error_code ec;
                        std::filesystem::remove(std::string(workdir) + entry.path, ec);
                    }
                }
            }
        } else if (!targets.empty()) {
            PathSpec spec(targets);
            git_checkout_options opts;
            Check(git_checkout_options_init(&opts, GIT_CHECKOUT_OPTIONS_VERSION), "checkout init");
            opts.checkout_strategy = GIT_CHECKOUT_FORCE | GIT_CHECKOUT_DISABLE_PATHSPEC_MATCH;
            opts.paths = spec.array;
            Check(git_checkout_head(repo, &opts), "Unable to discard changes");
            if (workdir) {
                for (const auto &entry : entries) {
                    if ((entry.flags & GIT_STATUS_WT_NEW) &&
                        std::find(paths.begin(), paths.end(), entry.path) != paths.end()) {
                        std::error_code ec;
                        std::filesystem::remove(std::string(workdir) + entry.path, ec);
                    }
                }
            }
        }
        JsonBuilder json;
        json.BeginObject();
        json.PairNum("discarded", discarded);
        json.EndObject();
        return json.Take();
    }

    std::string Commit(int repoId, const std::string &message,
                       const std::string &authorName, const std::string &authorEmail)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) {
            throw std::runtime_error("Repository not found");
        }
        if (message.empty()) {
            throw std::runtime_error("Commit message is required");
        }
        git_index *index = nullptr;
        Check(git_repository_index(&index, repo), "Unable to open index");
        git_oid treeOid;
        Check(git_index_write_tree(&treeOid, index), "Unable to write tree");
        git_index_free(index);

        git_tree *tree = nullptr;
        Check(git_tree_lookup(&tree, repo, &treeOid), "Unable to lookup tree");

        git_commit *parent = nullptr;
        int parentError = git_revparse_single(reinterpret_cast<git_object **>(&parent), repo, "HEAD");
        if (parentError != 0 && parentError != GIT_ENOTFOUND) {
            git_tree_free(tree);
            Check(parentError, "Unable to resolve HEAD");
        }

        git_signature *sig = nullptr;
        int sigError = FillSignature(&sig, repo, authorName, authorEmail);
        git_tree *parentsTree = nullptr;
        git_oid commitOid;
        int commitError = 0;
        if (sigError == 0) {
            const git_commit *parents[1] = {parent};
            commitError = git_commit_create(&commitOid, repo, "HEAD",
                                            sig, sig, nullptr, message.c_str(),
                                            tree, parent ? 1 : 0, parents);
        }
        std::string result;
        if (commitError < 0) {
            result = LastGitError("Unable to create commit");
        } else {
            git_commit *created = nullptr;
            JsonBuilder json;
            json.BeginObject();
            json.Pair("oid", OidToString(&commitOid));
            json.Pair("message", message);
            if (git_commit_lookup(&created, repo, &commitOid) == 0) {
                AppendSignatureScalar(json, "author", git_commit_author(created));
                json.PairNum("time", static_cast<long long>(git_commit_time(created)));
                git_commit_free(created);
            }
            json.EndObject();
            result = json.Take();
        }
        if (sig) git_signature_free(sig);
        if (parent) git_commit_free(parent);
        if (tree) git_tree_free(tree);
        if (commitError < 0) throw std::runtime_error(result);
        return result;
    }

    // ---------------------------------------------------------------------------
    // Branches & commits
    // ---------------------------------------------------------------------------
    std::string ListBranches(int repoId)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) {
            throw std::runtime_error("Repository not found");
        }
        JsonBuilder json;
        json.BeginArray();
        for (git_branch_t type : {GIT_BRANCH_LOCAL, GIT_BRANCH_REMOTE}) {
            git_branch_iterator *iter = nullptr;
            Check(git_branch_iterator_new(&iter, repo, type), "Unable to iterate branches");
            git_reference *ref = nullptr;
            git_branch_t branchType = type;
            while (git_branch_next(&ref, &branchType, iter) == 0) {
                const char *name = nullptr;
                if (git_branch_name(&name, ref) == 0 && name) {
                    std::string target;
                    const git_oid *targetOid = git_reference_target(ref);
                    if (targetOid) {
                        target = OidToString(targetOid);
                    } else {
                        git_object *peeled = nullptr;
                        if (git_reference_peel(&peeled, ref, GIT_OBJ_COMMIT) == 0) {
                            target = OidToString(git_commit_id(reinterpret_cast<git_commit *>(peeled)));
                            git_object_free(peeled);
                        }
                    }
                    std::string upstream;
                    git_buf buf = GIT_BUF_INIT;
                    if (type == GIT_BRANCH_LOCAL &&
                        git_branch_upstream_name(&buf, repo, git_reference_name(ref)) == 0 &&
                        buf.ptr) {
                        upstream = buf.ptr;
                    }
                    git_buf_dispose(&buf);

                    json.BeginObject();
                    json.Pair("name", name);
                    json.PairBool("isRemote", type == GIT_BRANCH_REMOTE);
                    json.PairBool("isHead", type == GIT_BRANCH_LOCAL && git_branch_is_head(ref) == 1);
                    json.Pair("target", target);
                    json.Pair("upstream", upstream);
                    json.EndObject();
                }
                git_reference_free(ref);
            }
            git_branch_iterator_free(iter);
        }
        json.EndArray();
        return json.Take();
    }

    static void CheckoutCommit(git_repository *repo, git_object *commitObj, bool force = false)
    {
        git_checkout_options opts;
        Check(git_checkout_options_init(&opts, GIT_CHECKOUT_OPTIONS_VERSION), "checkout init");
        opts.checkout_strategy = force
            ? (GIT_CHECKOUT_FORCE | GIT_CHECKOUT_REMOVE_UNTRACKED)
            : GIT_CHECKOUT_SAFE;
        Check(git_checkout_tree(repo, commitObj, &opts), "Unable to checkout working tree");
    }

    std::string CreateBranch(int repoId, const std::string &name, bool checkout,
                             const std::string &targetOid)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) throw std::runtime_error("Repository not found");
        if (name.empty()) throw std::runtime_error("Branch name is required");

        int valid = 0;
        Check(git_branch_name_is_valid(&valid, name.c_str()), "Invalid branch name");
        if (!valid) throw std::runtime_error("Invalid branch name");

        git_object *headObj = nullptr;
        if (!targetOid.empty()) {
            git_oid oid;
            Check(git_oid_fromstr(&oid, targetOid.c_str()), "Invalid commit OID");
            Check(git_object_lookup(&headObj, repo, &oid, GIT_OBJ_COMMIT),
                  "Unable to resolve target commit");
        } else {
            Check(git_revparse_single(&headObj, repo, "HEAD"), "Unable to resolve HEAD");
        }
        git_reference *ref = nullptr;
        int err = git_branch_create(&ref, repo, name.c_str(),
                                    reinterpret_cast<git_commit *>(headObj), false);
        if (err < 0) {
            std::string msg = LastGitError("Unable to create branch");
            git_object_free(headObj);
            throw std::runtime_error(msg);
        }
        if (checkout) {
            try {
                CheckoutCommit(repo, headObj);
                Check(git_repository_set_head(repo, git_reference_name(ref)), "Unable to switch HEAD");
            } catch (...) {
                git_reference_free(ref);
                git_object_free(headObj);
                throw;
            }
        }
        git_reference_free(ref);
        git_object_free(headObj);
        JsonBuilder json;
        json.BeginObject();
        json.Pair("name", name);
        json.PairBool("isHead", checkout);
        json.EndObject();
        return json.Take();
    }

    std::string CheckoutBranch(int repoId, const std::string &name, bool force)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) throw std::runtime_error("Repository not found");
        if (name.empty()) throw std::runtime_error("Branch name is required");

        git_reference *ref = nullptr;
        bool isRemote = false;
        int err = git_branch_lookup(&ref, repo, name.c_str(), GIT_BRANCH_LOCAL);
        if (err == GIT_ENOTFOUND) {
            err = git_branch_lookup(&ref, repo, name.c_str(), GIT_BRANCH_REMOTE);
            isRemote = true;
        }
        Check(err, ("Branch not found: " + name).c_str());

        git_object *commitObj = nullptr;
        Check(git_reference_peel(&commitObj, ref, GIT_OBJ_COMMIT), "Unable to resolve branch commit");

        std::string localName = name;
        if (isRemote) {
            // origin/main -> main (strip remote prefix)
            auto slash = localName.find('/');
            std::string shortName = slash == std::string::npos ? localName : localName.substr(slash + 1);
            git_reference *localRef = nullptr;
            int localErr = git_branch_lookup(&localRef, repo, shortName.c_str(), GIT_BRANCH_LOCAL);
            if (localErr == GIT_ENOTFOUND) {
                Check(git_branch_create(&localRef, repo, shortName.c_str(),
                                        reinterpret_cast<git_commit *>(commitObj), false),
                      "Unable to create local tracking branch");
            } else {
                Check(localErr, "Unable to lookup local branch");
            }
            git_branch_set_upstream(localRef, name.c_str());
            localName = shortName;
            git_reference_free(localRef);
        }

        if (force) {
            (void)git_repository_state_cleanup(repo);
        }
        CheckoutCommit(repo, commitObj, force);
        std::string refName = "refs/heads/" + localName;
        Check(git_repository_set_head(repo, refName.c_str()), "Unable to switch HEAD");
        git_object_free(commitObj);
        git_reference_free(ref);

        JsonBuilder json;
        json.BeginObject();
        json.Pair("name", localName);
        json.PairBool("isHead", true);
        json.EndObject();
        return json.Take();
    }

    std::string DeleteBranch(int repoId, const std::string &name, bool force)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) throw std::runtime_error("Repository not found");
        git_reference *ref = nullptr;
        Check(git_branch_lookup(&ref, repo, name.c_str(), GIT_BRANCH_LOCAL),
              ("Branch not found: " + name).c_str());
        if (git_branch_is_head(ref) == 1) {
            git_reference_free(ref);
            throw std::runtime_error("Cannot delete the currently checked-out branch");
        }
        (void)force;
        Check(git_branch_delete(ref), "Unable to delete branch");
        JsonBuilder json;
        json.BeginObject();
        json.Pair("name", name);
        json.PairBool("deleted", true);
        json.EndObject();
        return json.Take();
    }

    std::string ListCommits(int repoId, const std::string &refName, int limit, int skip)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) throw std::runtime_error("Repository not found");
        if (limit <= 0) limit = 50;
        if (skip < 0) skip = 0;

        git_reference *ref = nullptr;
        git_object *peeled = nullptr;
        if (refName.empty()) {
            Check(git_repository_head(&ref, repo), "No default branch found");
        } else {
            std::string fullRef = "refs/heads/" + refName;
            int err = git_reference_lookup(&ref, repo, fullRef.c_str());
            if (err != 0) {
                fullRef = "refs/remotes/" + refName;
                err = git_reference_lookup(&ref, repo, fullRef.c_str());
            }
            if (err != 0) {
                err = git_reference_lookup(&ref, repo, refName.c_str());
            }
            if (err != 0) {
                err = git_revparse_single(&peeled, repo, refName.c_str());
                if (err != 0) throw std::runtime_error("Ref not found: " + refName);
            }
        }

        git_revwalk *walker = nullptr;
        Check(git_revwalk_new(&walker, repo), "Unable to create commit walker");
        if (peeled) {
            Check(git_revwalk_push(walker, git_object_id(peeled)), "Unable to walk commits");
        } else {
            Check(git_revwalk_push_ref(walker, git_reference_name(ref)), "Unable to walk commits");
        }
        git_revwalk_sorting(walker, static_cast<git_sort_t>(GIT_SORT_TOPOLOGICAL | GIT_SORT_TIME));

        JsonBuilder json;
        json.BeginArray();
        int skipped = 0, emitted = 0;
        git_oid oid;
        while (git_revwalk_next(&oid, walker) == 0) {
            if (skipped < skip) {
                ++skipped;
                continue;
            }
            git_commit *commit = nullptr;
            if (git_commit_lookup(&commit, repo, &oid) != 0) continue;

            json.BeginObject();
            json.Pair("oid", OidToString(git_commit_id(commit)));
            json.Pair("message", git_commit_message(commit) ? git_commit_message(commit) : "");
            json.Pair("summary", git_commit_summary(commit) ? git_commit_summary(commit) : "");
            AppendSignatureScalar(json, "author", git_commit_author(commit));
            AppendSignatureScalar(json, "committer", git_commit_committer(commit));
            json.PairNum("time", static_cast<long long>(git_commit_time(commit)));
            json.Key("parents");
            json.BeginArray();
            for (unsigned int i = 0; i < git_commit_parentcount(commit); ++i) {
                git_commit *parent = nullptr;
                if (git_commit_parent(&parent, commit, i) == 0) {
                    json.Str(OidToString(git_commit_id(parent)));
                    git_commit_free(parent);
                }
            }
            json.EndArray();
            json.EndObject();
            git_commit_free(commit);
            if (++emitted >= limit) break;
        }
        json.EndArray();
        git_revwalk_free(walker);
        if (ref) git_reference_free(ref);
        if (peeled) git_object_free(peeled);
        return json.Take();
    }

    // Full commit DAG across all references so the UI can render branch topology.
    std::string GetCommitGraph(int repoId, int limit)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) throw std::runtime_error("Repository not found");
        if (limit <= 0) limit = 200;
        if (limit > 500) limit = 500;

        std::string headOidStr;
        git_oid headOid = {};
        git_object *headObj = nullptr;
        if (git_revparse_single(&headObj, repo, "HEAD^{commit}") == 0) {
            headOid = *git_object_id(headObj);
            headOidStr = OidToString(&headOid);
            git_object_free(headObj);
        }

        // Map every ref tip to all labels pointing at the same commit.
        std::map<std::string, std::vector<std::string>> refsByOid;
        std::vector<git_oid> tips;
        git_reference_iterator *refIter = nullptr;
        Check(git_reference_iterator_new(&refIter, repo), "Unable to iterate references");
        git_reference *ref = nullptr;
        while (git_reference_next(&ref, refIter) == 0) {
            git_object *obj = nullptr;
            if (git_reference_peel(&obj, ref, GIT_OBJ_COMMIT) == 0) {
                std::string oid = OidToString(git_object_id(obj));
                std::string fullName = git_reference_name(ref) ? git_reference_name(ref) : "";
                std::string label = fullName;
                if (fullName == "HEAD") {
                    label = "HEAD";
                } else if (fullName.rfind("refs/heads/", 0) == 0) {
                    label = fullName.substr(11);
                } else if (fullName.rfind("refs/remotes/", 0) == 0) {
                    label = fullName.substr(13);
                } else if (fullName.rfind("refs/tags/", 0) == 0) {
                    label = "tag: " + fullName.substr(10);
                }
                refsByOid[oid].push_back(label);
                tips.push_back(*git_object_id(obj));
            }
            git_object_free(obj);
            git_reference_free(ref);
        }
        git_reference_iterator_free(refIter);

        // Determine which commits belong to HEAD's ancestry.
        std::set<std::string> headAncestors;
        if (!headOidStr.empty()) {
            git_revwalk *headWalk = nullptr;
            if (git_revwalk_new(&headWalk, repo) == 0) {
                git_revwalk_push(headWalk, &headOid);
                git_revwalk_sorting(headWalk, GIT_SORT_TOPOLOGICAL);
                git_oid oid;
                while (git_revwalk_next(&oid, headWalk) == 0) {
                    headAncestors.insert(OidToString(&oid));
                }
                git_revwalk_free(headWalk);
            }
        }

        git_revwalk *walker = nullptr;
        Check(git_revwalk_new(&walker, repo), "Unable to create commit walker");
        for (const auto &tip : tips) {
            git_revwalk_push(walker, &tip);
        }
        git_revwalk_sorting(walker, static_cast<git_sort_t>(GIT_SORT_TOPOLOGICAL | GIT_SORT_TIME));

        JsonBuilder json;
        json.BeginObject();
        json.Pair("headOid", headOidStr);
        json.Key("commits");
        json.BeginArray();
        git_oid oid;
        int emitted = 0;
        while (emitted < limit && git_revwalk_next(&oid, walker) == 0) {
            git_commit *commit = nullptr;
            if (git_commit_lookup(&commit, repo, &oid) != 0) continue;
            std::string oidStr = OidToString(git_commit_id(commit));
            unsigned int parentCount = git_commit_parentcount(commit);

            json.BeginObject();
            json.Pair("oid", oidStr);
            json.Pair("message", git_commit_message(commit) ? git_commit_message(commit) : "");
            json.Pair("summary", git_commit_summary(commit) ? git_commit_summary(commit) : "");
            AppendSignatureScalar(json, "author", git_commit_author(commit));
            AppendSignatureScalar(json, "committer", git_commit_committer(commit));
            json.PairNum("time", static_cast<long long>(git_commit_time(commit)));
            json.PairBool("isMerge", parentCount > 1);
            json.PairBool("isOnHead", headAncestors.count(oidStr) != 0);
            json.Key("parents");
            json.BeginArray();
            for (unsigned int i = 0; i < parentCount; ++i) {
                git_commit *parent = nullptr;
                if (git_commit_parent(&parent, commit, i) == 0) {
                    json.Str(OidToString(git_commit_id(parent)));
                    git_commit_free(parent);
                }
            }
            json.EndArray();
            json.Key("refs");
            json.BeginArray();
            auto refIt = refsByOid.find(oidStr);
            if (refIt != refsByOid.end()) {
                for (const auto &label : refIt->second) json.Str(label);
            }
            json.EndArray();
            json.EndObject();
            git_commit_free(commit);
            ++emitted;
        }
        json.EndArray();
        json.EndObject();
        git_revwalk_free(walker);
        return json.Take();
    }

    std::string GetRemotes(int repoId)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) throw std::runtime_error("Repository not found");
        JsonBuilder json;
        AppendRemotes(json, repo, false);
        return json.Take();
    }

    std::string AddRemote(int repoId, const std::string &name, const std::string &url)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) throw std::runtime_error("Repository not found");
        git_remote *remote = nullptr;
        Check(git_remote_create(&remote, repo, name.c_str(), url.c_str()),
              "Unable to add remote");
        git_remote_free(remote);
        JsonBuilder json;
        json.BeginObject();
        json.Pair("name", name);
        json.Pair("url", url);
        json.EndObject();
        return json.Take();
    }

    // ---------------------------------------------------------------------------
    // Diff
    // ---------------------------------------------------------------------------
    struct DiffLineData
    {
        char origin = ' ';
        int oldLine = -1;
        int newLine = -1;
        std::string content;
    };

    struct DiffHunkData
    {
        std::string header;
        int oldStart = 0;
        int newStart = 0;
        std::vector<DiffLineData> lines;
    };

    struct DiffFileData
    {
        std::string path;
        std::string oldPath;
        char status = '?';
        bool binary = false;
        int additions = 0;
        int deletions = 0;
        std::vector<DiffHunkData> hunks;
    };

    struct DiffContext
    {
        std::deque<DiffFileData> files;
        size_t totalLines = 0;
        const size_t maxLines = 5000;
    };

    static int DiffFileCb(const git_diff_delta *delta, float, void *payload)
    {
        auto *ctx = static_cast<DiffContext *>(payload);
        DiffFileData file;
        file.path = delta->new_file.path ? delta->new_file.path : "";
        file.oldPath = delta->old_file.path ? delta->old_file.path : "";
        file.status = static_cast<char>(delta->status);
        file.binary = (delta->flags & GIT_DIFF_FLAG_BINARY) != 0;
        ctx->files.push_back(std::move(file));
        return 0;
    }

    static int DiffHunkCb(const git_diff_delta *, const git_diff_hunk *hunk, void *payload)
    {
        auto *ctx = static_cast<DiffContext *>(payload);
        if (ctx->files.empty()) return 0;
        DiffHunkData data;
        data.header.assign(hunk->header, hunk->header_len);
        while (!data.header.empty() && (data.header.back() == '\n' || data.header.back() == '\r')) {
            data.header.pop_back();
        }
        data.oldStart = hunk->old_start;
        data.newStart = hunk->new_start;
        ctx->files.back().hunks.push_back(std::move(data));
        return 0;
    }

    static int DiffLineCb(const git_diff_delta *, const git_diff_hunk *,
                          const git_diff_line *line, void *payload)
    {
        auto *ctx = static_cast<DiffContext *>(payload);
        if (ctx->files.empty() || ctx->files.back().hunks.empty()) return 0;
        if (ctx->totalLines >= ctx->maxLines) return 0;
        DiffLineData data;
        data.origin = line->origin;
        data.oldLine = line->old_lineno;
        data.newLine = line->new_lineno;
        if (line->content && line->content_len > 0) {
            data.content.assign(line->content, line->content_len);
            while (!data.content.empty() &&
                   (data.content.back() == '\n' || data.content.back() == '\r')) {
                data.content.pop_back();
            }
        }
        if (line->origin == GIT_DIFF_LINE_ADDITION) ++ctx->files.back().additions;
        if (line->origin == GIT_DIFF_LINE_DELETION) ++ctx->files.back().deletions;
        ctx->files.back().hunks.back().lines.push_back(std::move(data));
        ++ctx->totalLines;
        return 0;
    }

    static const char *DeltaStatusLabel(char status)
    {
        switch (status) {
            case GIT_DELTA_ADDED: return "added";
            case GIT_DELTA_DELETED: return "deleted";
            case GIT_DELTA_MODIFIED: return "modified";
            case GIT_DELTA_RENAMED: return "renamed";
            case GIT_DELTA_COPIED: return "copied";
            case GIT_DELTA_TYPECHANGE: return "typechange";
            case GIT_DELTA_CONFLICTED: return "conflicted";
            default: return "unknown";
        }
    }

    std::string GetDiff(int repoId, const std::string &mode, const std::string &oid,
                        const std::vector<std::string> &paths)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) throw std::runtime_error("Repository not found");

        git_diff_options opts;
        Check(git_diff_options_init(&opts, GIT_DIFF_OPTIONS_VERSION), "diff init");
        opts.context_lines = 3;
        PathSpec spec(paths);
        if (spec.array.count > 0) {
            opts.pathspec = spec.array;
        }

        git_diff *diff = nullptr;
        git_tree *oldTree = nullptr;
        git_tree *newTree = nullptr;
        git_commit *commit = nullptr;
        git_commit *parent = nullptr;
        git_object *headObj = nullptr;
        bool ownsOldTree = false;

        try {
            if (mode == "unstaged" || mode == "working" || mode.empty()) {
                Check(git_diff_index_to_workdir(&diff, repo, nullptr, &opts), "Unable to compute diff");
            } else if (mode == "staged") {
                int err = git_revparse_single(&headObj, repo, "HEAD^{tree}");
                if (err == 0) {
                    oldTree = reinterpret_cast<git_tree *>(headObj);
                } else if (err != GIT_ENOTFOUND) {
                    Check(err, "Unable to resolve HEAD tree");
                }
                Check(git_diff_tree_to_index(&diff, repo, oldTree, nullptr, &opts),
                      "Unable to compute staged diff");
            } else if (mode == "commit" || mode == "head") {
                std::string target = (mode == "head" || oid.empty()) ? "HEAD" : oid;
                git_object *obj = nullptr;
                Check(git_revparse_single(&obj, repo, target.c_str()),
                      ("Unable to resolve commit: " + target).c_str());
                commit = reinterpret_cast<git_commit *>(obj);
                Check(git_commit_tree(&newTree, commit), "Unable to resolve commit tree");
                if (git_commit_parentcount(commit) > 0) {
                    Check(git_commit_parent(&parent, commit, 0), "Unable to resolve parent commit");
                    Check(git_commit_tree(&oldTree, parent), "Unable to resolve parent tree");
                    ownsOldTree = true;
                }
                Check(git_diff_tree_to_tree(&diff, repo, oldTree, newTree, &opts),
                      "Unable to compute commit diff");
            } else {
                throw std::runtime_error("Unknown diff mode: " + mode);
            }

            DiffContext ctx;
            Check(git_diff_foreach(diff, DiffFileCb, nullptr, DiffHunkCb, DiffLineCb, &ctx),
                  "Unable to read diff");

            JsonBuilder json;
            json.BeginObject();
            json.Pair("mode", mode);
            json.Key("files");
            json.BeginArray();
            for (const auto &file : ctx.files) {
                json.BeginObject();
                json.Pair("path", file.path.empty() ? file.oldPath : file.path);
                json.Pair("oldPath", file.oldPath);
                json.Pair("status", DeltaStatusLabel(file.status));
                json.PairBool("binary", file.binary);
                json.PairNum("additions", file.additions);
                json.PairNum("deletions", file.deletions);
                json.Key("hunks");
                json.BeginArray();
                for (const auto &hunk : file.hunks) {
                    json.BeginObject();
                    json.Pair("header", hunk.header);
                    json.PairNum("oldStart", hunk.oldStart);
                    json.PairNum("newStart", hunk.newStart);
                    json.Key("lines");
                    json.BeginArray();
                    for (const auto &line : hunk.lines) {
                        json.BeginObject();
                        json.Pair("type", std::string(1, line.origin));
                        json.Pair("content", line.content);
                        json.PairNum("oldLine", line.oldLine);
                        json.PairNum("newLine", line.newLine);
                        json.EndObject();
                    }
                    json.EndArray();
                    json.EndObject();
                }
                json.EndArray();
                json.EndObject();
            }
            json.EndArray();
            json.EndObject();
            git_diff_free(diff);
            if (parent) git_commit_free(parent);
            if (commit) git_commit_free(commit);
            if (headObj) git_object_free(headObj);
            if (ownsOldTree && oldTree) git_tree_free(oldTree);
            if (newTree) git_tree_free(newTree);
            return json.Take();
        } catch (...) {
            if (diff) git_diff_free(diff);
            if (parent) git_commit_free(parent);
            if (commit) git_commit_free(commit);
            if (headObj) git_object_free(headObj);
            if (ownsOldTree && oldTree) git_tree_free(oldTree);
            if (newTree) git_tree_free(newTree);
            throw;
        }
    }

    // ---------------------------------------------------------------------------
    // Credentials / remote helpers
    // ---------------------------------------------------------------------------
    struct RemoteContext
    {
        std::string username;
        std::string password;
        int credAttempts = 0;
        int submoduleDepth = 0;
        int stageIndex = 0;
        int stageCount = 0;
        std::string pushRejection;
        std::string pushRemoteMessage;
        ProxyConfig proxy;
        ProgressReporter progress;
    };

    static std::string NetworkError(const char *context, const RemoteContext &ctx)
    {
        std::string message = LastGitError(context);
        if (message.find("status code: 403") != std::string::npos) {
            return std::string("EGITUI_AUTH_FAILED EGITUI_HTTP_403 ") + message +
                   " (Access denied: check PAT scope/permissions, SSO authorization, and write "
                   "access to this repository)";
        }
        if (message.find("status code: 401") != std::string::npos) {
            return std::string("EGITUI_AUTH_FAILED EGITUI_HTTP_401 ") + message +
                   " (Authentication rejected: check username and PAT)";
        }
        if (ctx.credAttempts > 0 && message.find("EGITUI_AUTH_FAILED") == std::string::npos) {
            return std::string("EGITUI_AUTH_FAILED ") + message;
        }
        return message;
    }

    static int FailCredentials(const char *reason)
    {
        git_error_set_str(GIT_ERROR_NET, reason);
        return GIT_EUSER;
    }

    static int CredentialCallback(git_credential **out, const char *url,
                                  const char *usernameFromUrl, unsigned int allowedTypes,
                                  void *payload)
    {
        auto *ctx = static_cast<RemoteContext *>(payload);
        if (!ctx) {
            return FailCredentials("EGITUI_AUTH_FAILED: Missing remote context");
        }
        if (++ctx->credAttempts > 3) {
            bool githubFineGrained =
                url && std::string(url).find("github.com") != std::string::npos &&
                ctx->password.rfind("github_pat_", 0) == 0;
            return FailCredentials(
                githubFineGrained
                    ? "EGITUI_AUTH_FAILED: GitHub rejected this fine-grained PAT for Git "
                      "operations (HTTP 401). Even if the REST API accepts it, Git push can "
                      "require a classic PAT with the repo scope or an SSH key."
                    : "EGITUI_AUTH_FAILED: Authentication was rejected. For HTTPS remotes, "
                      "provide a username and Personal Access Token (PAT) in Remote "
                      "Authentication.");
        }

        if (allowedTypes & GIT_CREDENTIAL_USERPASS_PLAINTEXT) {
            if (!ctx->username.empty() && !ctx->password.empty()) {
                std::string user = ctx->username;
                return git_credential_userpass_plaintext_new(out, user.c_str(),
                                                             ctx->password.c_str());
            }
            // libgit2 does not invoke git credential helpers; ask the UI for a PAT.
            return FailCredentials(
                "EGITUI_AUTH_FAILED: Authentication required. Provide a username and Personal "
                "Access Token (PAT) in Remote Authentication.");
        }
        if (allowedTypes & GIT_CREDENTIAL_DEFAULT) {
            int err = git_credential_default_new(out);
            if (err == 0) return 0;
        }
        if (allowedTypes & GIT_CREDENTIAL_SSH_KEY ||
            allowedTypes & GIT_CREDENTIAL_SSH_INTERACTIVE ||
            allowedTypes & GIT_CREDENTIAL_SSH_CUSTOM) {
            int err = git_credential_default_new(out);
            if (err == 0) return 0;
        }
        (void)url;
        (void)usernameFromUrl;
        return FailCredentials(
            "EGITUI_AUTH_FAILED: No supported credential method available for this remote.");
    }

    static int TransferProgressCallback(const git_transfer_progress *stats, void *payload)
    {
        auto *ctx = static_cast<RemoteContext *>(payload);
        if (ctx && ctx->progress && stats) {
            std::ostringstream msg;
            if (ctx->submoduleDepth > 0) {
                msg << "Submodule transfer: received " << stats->received_objects << "/"
                    << stats->total_objects << " objects";
            } else {
                msg << "Receiving objects: " << stats->received_objects << "/" << stats->total_objects
                    << " (indexed " << stats->indexed_objects << ", local "
                    << stats->local_objects << ", downloaded "
                    << (stats->received_bytes / 1024) << " KB)";
            }
            int received = static_cast<int>(stats->received_objects);
            int total = static_cast<int>(stats->total_objects);
            if (ctx->stageCount > 0 && ctx->submoduleDepth == 0) {
                int localPercent = total > 0 ? (received * 100) / total : 0;
                received = ctx->stageIndex * 100 + localPercent;
                total = ctx->stageCount * 100;
            }
            ctx->progress(received, total, msg.str());
        }
        return 0;
    }

    static int SidebandProgressCallback(const char *str, int len, void *payload)
    {
        auto *ctx = static_cast<RemoteContext *>(payload);
        if (ctx && ctx->progress && str && len > 0) {
            std::string text(str, static_cast<size_t>(len));
            while (!text.empty() && (text.back() == '\r' || text.back() == '\n')) {
                text.pop_back();
            }
            if (!text.empty()) {
                ctx->pushRemoteMessage += text + "\n";
                if (ctx->pushRemoteMessage.size() > 1024) {
                    ctx->pushRemoteMessage.erase(0, ctx->pushRemoteMessage.size() - 1024);
                }
                if (ctx->submoduleDepth > 0) {
                    ctx->progress(-1, -1, "Submodule remote: " + text);
                } else {
                    ctx->progress(-1, -1, "Remote: " + text);
                }
            }
        }
        return 0;
    }

    struct SubmoduleLogContext
    {
        RemoteContext *ctx = nullptr;
        std::string label;
    };

    static void SubmoduleCheckoutProgressCb(const char *path, size_t completed_steps,
                                            size_t total_steps, void *payload)
    {
        auto *state = static_cast<SubmoduleLogContext *>(payload);
        if (state && state->ctx && state->ctx->progress) {
            std::ostringstream msg;
            msg << state->label << ": checkout " << completed_steps << "/" << total_steps;
            if (path && completed_steps == 0) msg << " (" << path << ")";
            state->ctx->progress(-1, -1, msg.str());
        }
    }

    static int PushUpdateCallback(const char *refname, const char *status, void *payload)
    {
        auto *ctx = static_cast<RemoteContext *>(payload);
        // libgit2 passes NULL/empty status for accepted refs and a message for rejections.
        // Returning 0 here makes git_remote_push report success even when the remote
        // refused the update, so abort on any rejection status.
        if (ctx && status && *status && std::string(status) != "ok") {
            ctx->pushRejection = std::string(refname ? refname : "ref") + ": " + status;
            return -1;
        }
        return 0;
    }

    static void SetupCallbacks(git_remote_callbacks &callbacks, RemoteContext &ctx)
    {
        git_remote_init_callbacks(&callbacks, GIT_REMOTE_CALLBACKS_VERSION);
        callbacks.credentials = CredentialCallback;
        callbacks.sideband_progress = SidebandProgressCallback;
        callbacks.transfer_progress = TransferProgressCallback;
        callbacks.push_update_reference = PushUpdateCallback;
        callbacks.payload = &ctx;
    }

    static void ApplyProxy(git_proxy_options &proxyOpts, const ProxyConfig &proxy)
    {
        git_proxy_options_init(&proxyOpts, GIT_PROXY_OPTIONS_VERSION);
        if (proxy.mode == "none") {
            proxyOpts.type = GIT_PROXY_NONE;
        } else if (proxy.mode == "specified" && !proxy.url.empty()) {
            proxyOpts.type = GIT_PROXY_SPECIFIED;
            proxyOpts.url = proxy.url.c_str();
        } else {
            proxyOpts.type = GIT_PROXY_AUTO;
        }
    }

    static std::string MaskProxyUrl(const std::string &url)
    {
        auto at = url.find('@');
        if (at == std::string::npos) return url;
        auto scheme = url.find("://");
        if (scheme == std::string::npos) return url;
        return url.substr(0, scheme + 3) + "***:***@" + url.substr(at + 1);
    }

    struct SubmoduleWalkState
    {
        RemoteContext *ctx = nullptr;
        std::string prefix;
        int depth = 0;
        int failures = 0;
    };

    static int SubmoduleForeachCb(git_submodule *submodule, const char *name, void *payload)
    {
        auto *state = static_cast<SubmoduleWalkState *>(payload);
        if (!state || !state->ctx || !name || state->depth >= 5) return 0;
        std::string label = state->prefix + name;
        if (state->ctx->progress) {
            state->ctx->progress(-1, -1, "Cloning submodule: " + label);
        }

        git_submodule_update_options opts;
        Check(git_submodule_update_options_init(&opts, GIT_SUBMODULE_UPDATE_OPTIONS_VERSION),
              "submodule update options init");
        state->ctx->submoduleDepth = state->depth + 1;
        SetupCallbacks(opts.fetch_opts.callbacks, *state->ctx);
        ApplyProxy(opts.fetch_opts.proxy_opts, state->ctx->proxy);
        SubmoduleLogContext logCtx{state->ctx, label};
        opts.checkout_opts.progress_cb = SubmoduleCheckoutProgressCb;
        opts.checkout_opts.progress_payload = &logCtx;

        int err = git_submodule_update(submodule, 1, &opts);
        state->ctx->submoduleDepth = state->depth;
        if (err < 0) {
            ++state->failures;
            const git_error *last = git_error_last();
            std::string detail = last && last->message ? last->message : "unknown error";
            if (state->ctx->progress) {
                state->ctx->progress(-1, -1, "Submodule failed: " + label + " - " + detail);
            }
            return 0;
        }
        if (state->ctx->progress) {
            state->ctx->progress(-1, -1, "Submodule done: " + label);
        }

        git_repository *subRepo = nullptr;
        if (git_submodule_open(&subRepo, submodule) == 0) {
            SubmoduleWalkState child{state->ctx, label + "/", state->depth + 1, 0};
            git_submodule_foreach(subRepo, SubmoduleForeachCb, &child);
            state->failures += child.failures;
            git_repository_free(subRepo);
        }
        return 0;
    }

    struct CloneRefInfo
    {
        std::string name;
        std::string oid;
        bool local = false;
    };

    static std::string NormalizeRemoteUrl(const std::string &url)
    {
        std::string s = url;
        while (!s.empty() && (s.back() == '/' || s.back() == '\\')) s.pop_back();
        if (s.size() > 4 && s.substr(s.size() - 4) == ".git") s.resize(s.size() - 4);
        std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) {
            return static_cast<char>(std::tolower(c));
        });
        return s;
    }

    static bool IsRefAvailableLocally(git_repository *repo, const std::string &remoteName,
                                      const std::string &refName, const std::string &expectedOid)
    {
        if (refName.rfind("refs/heads/", 0) != 0) return false;
        std::string tracking = "refs/remotes/" + remoteName + "/" + refName.substr(11);
        git_reference *ref = nullptr;
        if (git_reference_lookup(&ref, repo, tracking.c_str()) != 0) return false;
        const git_oid *oid = git_reference_target(ref);
        bool ok = oid && OidToString(oid) == expectedOid;
        git_reference_free(ref);
        return ok;
    }

    static std::string CloneStatePath(const std::string &localPath)
    {
        return (std::filesystem::path(localPath) / ".git" / "egitui-clone-state").string();
    }

    static int ReadCloneStep(const std::string &localPath, const std::string &targetRef)
    {
        std::ifstream in(CloneStatePath(localPath));
        if (!in) return -1;
        std::string line;
        int step = -1;
        while (std::getline(in, line)) {
            if (line.rfind("target=", 0) == 0 && line.substr(7) != targetRef) return -1;
            if (line.rfind("step=", 0) == 0) {
                try {
                    step = std::stoi(line.substr(5));
                } catch (...) {
                    return -1;
                }
            }
        }
        return step;
    }

    static void WriteCloneStep(const std::string &localPath, const std::string &targetRef, int step)
    {
        std::ofstream out(CloneStatePath(localPath), std::ios::trunc);
        out << "target=" << targetRef << "\nstep=" << step << "\n";
    }

    static void FetchBatchWithRetry(git_remote *remote, const std::vector<std::string> &refspecs,
                                    RemoteContext &ctx, const ProxyConfig &proxy, int depth,
                                    const std::string &label)
    {
        std::vector<char *> pointers;
        pointers.reserve(refspecs.size());
        for (const auto &spec : refspecs) {
            pointers.push_back(const_cast<char *>(spec.c_str()));
        }
        git_strarray arr{pointers.empty() ? nullptr : pointers.data(), pointers.size()};

        git_fetch_options opts;
        Check(git_fetch_options_init(&opts, GIT_FETCH_OPTIONS_VERSION), "fetch options init");
        SetupCallbacks(opts.callbacks, ctx);
        ApplyProxy(opts.proxy_opts, proxy);
        opts.download_tags = GIT_REMOTE_DOWNLOAD_TAGS_AUTO;
        opts.depth = depth;

        const int maxAttempts = 3;
        std::string lastError;
        for (int attempt = 1; attempt <= maxAttempts; ++attempt) {
            ctx.credAttempts = 0;
            int err = git_remote_fetch(remote, &arr, &opts, "clone");
            if (err == 0) return;
            lastError = LastGitError(("Fetch failed for " + label).c_str());
            if (ctx.progress) {
                ctx.progress(-1, -1, lastError);
            }
            if (attempt < maxAttempts) {
                int delay = attempt * 2;
                if (ctx.progress) {
                    ctx.progress(-1, -1, "Retrying " + label + " in " + std::to_string(delay) +
                                         "s (attempt " + std::to_string(attempt + 1) + "/" +
                                         std::to_string(maxAttempts) + ")");
                }
                std::this_thread::sleep_for(std::chrono::seconds(delay));
            }
        }
        throw std::runtime_error(lastError + " (partial download kept; click Continue clone to resume)");
    }

    std::string Clone(const std::string &url, const std::string &localPath,
                      const std::string &branch, const std::string &username,
                      const std::string &password, bool recursiveSubmodules,
                      const ProxyConfig &proxy, const ProgressReporter &progress,
                      bool chunked)
    {
        if (url.empty()) throw std::runtime_error("Repository URL is required");
        if (localPath.empty()) throw std::runtime_error("Local path is required");

        RemoteContext ctx;
        ctx.username = username;
        ctx.password = password;
        ctx.proxy = proxy;
        ctx.progress = progress;

        if (ctx.progress) {
            ctx.progress(0, 0, "Connecting to remote: " + url);
            if (proxy.mode == "specified" && !proxy.url.empty()) {
                ctx.progress(0, 0, "Using proxy: " + MaskProxyUrl(proxy.url));
            } else if (proxy.mode == "none") {
                ctx.progress(0, 0, "Proxy disabled");
            }
        }

        const std::filesystem::path dir(localPath);
        if (std::filesystem::exists(dir) && !std::filesystem::is_directory(dir)) {
            throw std::runtime_error("Target path exists and is not a directory: " + localPath);
        }

        git_repository *repo = nullptr;
        git_remote *remote = nullptr;
        try {
            if (std::filesystem::exists(dir)) {
                if (std::filesystem::exists(dir / ".git")) {
                    Check(git_repository_open(&repo, localPath.c_str()),
                          "Target folder is not a valid Git repository");
                    if (git_remote_lookup(&remote, repo, "origin") != 0) {
                        throw std::runtime_error(
                            "Target folder already contains a Git repository without an origin remote");
                    }
                    const char *originUrl = git_remote_url(remote);
                    if (!originUrl || NormalizeRemoteUrl(originUrl) != NormalizeRemoteUrl(url)) {
                        throw std::runtime_error("Target folder belongs to a different remote: " +
                                                 std::string(originUrl ? originUrl : ""));
                    }
                    if (ctx.progress) ctx.progress(0, 0, "Resuming partial clone at " + localPath);
                } else {
                    if (!std::filesystem::is_empty(dir)) {
                        throw std::runtime_error(
                            "Target folder already exists and is not a Git repository: " + localPath);
                    }
                    Check(git_repository_init(&repo, localPath.c_str(), false),
                          "Unable to initialize repository");
                    Check(git_remote_create(&remote, repo, "origin", url.c_str()),
                          "Unable to create origin remote");
                    if (ctx.progress) ctx.progress(0, 0, "Initialized repository for resumable clone");
                }
            } else {
                Check(git_repository_init(&repo, localPath.c_str(), false),
                      "Unable to initialize repository");
                Check(git_remote_create(&remote, repo, "origin", url.c_str()),
                      "Unable to create origin remote");
                if (ctx.progress) ctx.progress(0, 0, "Initialized repository for resumable clone");
            }

            git_remote_connect_options connectOpts;
            Check(git_remote_connect_options_init(&connectOpts, GIT_REMOTE_CONNECT_OPTIONS_VERSION),
                  "connect options init");
            SetupCallbacks(connectOpts.callbacks, ctx);
            ApplyProxy(connectOpts.proxy_opts, proxy);
            Check(git_remote_connect_ext(remote, GIT_DIRECTION_FETCH, &connectOpts),
                  "Unable to connect to remote");
            const git_remote_head **heads = nullptr;
            size_t headCount = 0;
            Check(git_remote_ls(&heads, &headCount, remote), "Unable to list remote refs");

            std::vector<CloneRefInfo> branches;
            std::string remoteHeadSymref;
            std::string remoteHeadOid;
            for (size_t i = 0; i < headCount; ++i) {
                const git_remote_head *h = heads[i];
                if (!h || !h->name) continue;
                std::string name = h->name;
                if (name == "HEAD") {
                    if (h->symref_target) remoteHeadSymref = h->symref_target;
                    remoteHeadOid = OidToString(&h->oid);
                    continue;
                }
                if (name.rfind("refs/heads/", 0) == 0) {
                    branches.push_back({name, OidToString(&h->oid), h->local == 1});
                }
            }
            git_remote_disconnect(remote);
            if (branches.empty()) throw std::runtime_error("Remote has no branches");

            std::string targetRef;
            if (!branch.empty()) {
                targetRef = branch.rfind("refs/heads/", 0) == 0 ? branch : "refs/heads/" + branch;
                bool found = false;
                for (const auto &b : branches) {
                    if (b.name == targetRef) { found = true; break; }
                }
                if (!found) throw std::runtime_error("Branch not found on remote: " + branch);
            } else if (!remoteHeadSymref.empty() && remoteHeadSymref.rfind("refs/heads/", 0) == 0) {
                targetRef = remoteHeadSymref;
            } else {
                for (const auto &b : branches) {
                    if (b.oid == remoteHeadOid) { targetRef = b.name; break; }
                }
                if (targetRef.empty()) targetRef = branches[0].name;
            }
            const std::string targetBranch = targetRef.substr(11);
            std::string targetOid;
            for (const auto &b : branches) {
                if (b.name == targetRef) { targetOid = b.oid; break; }
            }

            if (chunked) {
                // Depth ladder: each step downloads a small incremental slice and is recorded
                // in .git, so an interrupted download resumes from the last completed step.
                static const int kDepths[] = {1, 10, 50, 200, 1000, GIT_FETCH_DEPTH_UNSHALLOW};
                const int stepCount = static_cast<int>(sizeof(kDepths) / sizeof(kDepths[0]));
                int startStep = ReadCloneStep(localPath, targetRef);
                if (startStep < 0 || startStep > stepCount) startStep = 0;
                if (startStep > 0 && ctx.progress) {
                    ctx.progress(-1, -1, "Resuming chunked download from step " +
                                         std::to_string(startStep + 1) + "/" +
                                         std::to_string(stepCount));
                }
                ctx.stageCount = stepCount;
                ctx.stageIndex = startStep;
                std::string targetSpec = "+" + targetRef + ":refs/remotes/origin/" + targetBranch;
                for (int step = startStep; step < stepCount; ++step) {
                    if (ctx.progress) {
                        ctx.progress(-1, -1, "Downloading history chunk " +
                                             std::to_string(step + 1) + "/" +
                                             std::to_string(stepCount) +
                                             (kDepths[step] == GIT_FETCH_DEPTH_UNSHALLOW
                                                  ? " (full history)" : ""));
                    }
                    FetchBatchWithRetry(remote, {targetSpec}, ctx, proxy, kDepths[step], targetBranch);
                    ctx.stageIndex = step + 1;
                    WriteCloneStep(localPath, targetRef, step + 1);
                }
                ctx.stageIndex = 0;
                ctx.stageCount = 0;

                std::vector<std::string> restSpecs;
                for (const auto &b : branches) {
                    if (b.name == targetRef) continue;
                    if (IsRefAvailableLocally(repo, "origin", b.name, b.oid)) continue;
                    restSpecs.push_back("+" + b.name + ":refs/remotes/origin/" + b.name.substr(11));
                }
                if (ctx.progress && !restSpecs.empty()) {
                    ctx.progress(-1, -1, "Fetching remaining branches (" +
                                         std::to_string(restSpecs.size()) + ")");
                }
                const size_t groupSize = 8;
                for (size_t i = 0; i < restSpecs.size(); i += groupSize) {
                    size_t end = std::min(i + groupSize, restSpecs.size());
                    std::vector<std::string> group(restSpecs.begin() + i, restSpecs.begin() + end);
                    FetchBatchWithRetry(remote, group, ctx, proxy, GIT_FETCH_DEPTH_FULL,
                                        "remaining branches");
                }
            } else {
                std::vector<std::vector<std::string>> batches;
                if (!IsRefAvailableLocally(repo, "origin", targetRef, targetOid)) {
                    batches.push_back({"+" + targetRef + ":refs/remotes/origin/" + targetBranch});
                } else if (ctx.progress) {
                    ctx.progress(-1, -1, "Already downloaded: " + targetBranch);
                }

                std::vector<std::string> rest;
                for (const auto &b : branches) {
                    if (b.name == targetRef) continue;
                    if (IsRefAvailableLocally(repo, "origin", b.name, b.oid)) {
                        if (ctx.progress) ctx.progress(-1, -1, "Already downloaded: " + b.name.substr(11));
                        continue;
                    }
                    rest.push_back("+" + b.name + ":refs/remotes/origin/" + b.name.substr(11));
                }
                const size_t groupSize = 8;
                for (size_t i = 0; i < rest.size(); i += groupSize) {
                    size_t end = std::min(i + groupSize, rest.size());
                    batches.push_back(std::vector<std::string>(rest.begin() + i, rest.begin() + end));
                }

                ctx.stageCount = static_cast<int>(batches.size());
                ctx.stageIndex = 0;
                for (size_t i = 0; i < batches.size(); ++i) {
                    std::string label = i == 0 ? targetBranch : "branch group " + std::to_string(i + 1);
                    if (ctx.progress) {
                        ctx.progress(-1, -1, "Fetching " + label + " (" +
                                             std::to_string(i + 1) + "/" +
                                             std::to_string(batches.size()) + ")");
                    }
                    FetchBatchWithRetry(remote, batches[i], ctx, proxy, GIT_FETCH_DEPTH_FULL, label);
                    ctx.stageIndex = static_cast<int>(i + 1);
                }
                ctx.stageIndex = 0;
                ctx.stageCount = 0;
            }

            if (git_repository_head_unborn(repo) == 1) {
                git_oid targetId;
                Check(git_oid_fromstr(&targetId, targetOid.c_str()), "Invalid target commit OID");
                std::string localBranchRef = "refs/heads/" + targetBranch;
                git_reference *branchRef = nullptr;
                Check(git_reference_create(&branchRef, repo, localBranchRef.c_str(),
                                           &targetId, true, "clone"),
                      "Unable to create local branch");
                git_reference_free(branchRef);
                git_reference *headRef = nullptr;
                Check(git_reference_symbolic_create(&headRef, repo, "HEAD",
                                                    localBranchRef.c_str(), true, "clone"),
                      "Unable to set HEAD");
                git_reference_free(headRef);
                git_config *cfg = nullptr;
                if (git_repository_config(&cfg, repo) == 0) {
                    git_config_set_string(cfg, ("branch." + targetBranch + ".remote").c_str(), "origin");
                    git_config_set_string(cfg, ("branch." + targetBranch + ".merge").c_str(),
                                          targetRef.c_str());
                    git_config_free(cfg);
                }
                git_checkout_options coOpts;
                Check(git_checkout_options_init(&coOpts, GIT_CHECKOUT_OPTIONS_VERSION),
                      "checkout options init");
                coOpts.checkout_strategy = GIT_CHECKOUT_SAFE;
                Check(git_checkout_head(repo, &coOpts), "Unable to checkout cloned tree");
            }

            std::error_code ec;
            std::filesystem::remove(CloneStatePath(localPath), ec);
            if (ctx.progress) ctx.progress(100, 100, "Main repository cloned");
            git_remote_free(remote);
            git_repository_free(repo);
            remote = nullptr;
            repo = nullptr;

            if (recursiveSubmodules) {
                git_repository *subRepo = nullptr;
                Check(git_repository_open(&subRepo, localPath.c_str()),
                      "Unable to open cloned repository");
                SubmoduleWalkState state{&ctx, "", 0, 0};
                git_submodule_foreach(subRepo, SubmoduleForeachCb, &state);
                git_repository_free(subRepo);
                if (ctx.progress) {
                    ctx.progress(100, 100, state.failures > 0
                        ? "Submodules finished with " + std::to_string(state.failures) + " failure(s)"
                        : "All submodules cloned");
                }
            }
            return OpenRepository(localPath);
        } catch (...) {
            if (remote) git_remote_free(remote);
            if (repo) git_repository_free(repo);
            throw;
        }
    }

    static git_remote *LookupRemote(git_repository *repo, const std::string &remoteName)
    {
        std::string name = remoteName.empty() ? DefaultRemoteName(repo) : remoteName;
        git_remote *remote = nullptr;
        Check(git_remote_lookup(&remote, repo, name.c_str()),
              ("Remote not found: " + name).c_str());
        return remote;
    }

    std::string Fetch(int repoId, const std::string &remoteName,
                      const std::string &username, const std::string &password,
                      const ProxyConfig &proxy, const ProgressReporter &progress,
                      bool prune)
    {
        std::string path = GetRepositoryManager().Path(repoId);
        if (path.empty()) throw std::runtime_error("Repository not found");
        git_repository *repo = nullptr;
        Check(git_repository_open(&repo, path.c_str()), "Unable to open repository");
        git_remote *remote = nullptr;
        try {
            remote = LookupRemote(repo, remoteName);
            RemoteContext ctx;
            ctx.username = username;
            ctx.password = password;
            ctx.progress = progress;
            git_fetch_options opts;
            Check(git_fetch_options_init(&opts, GIT_FETCH_OPTIONS_VERSION), "fetch options init");
            SetupCallbacks(opts.callbacks, ctx);
            ApplyProxy(opts.proxy_opts, proxy);
            opts.prune = prune ? GIT_FETCH_PRUNE : GIT_FETCH_PRUNE_UNSPECIFIED;
            if (prune && progress) progress(-1, -1, "Pruning stale remote-tracking refs");
            if (git_remote_fetch(remote, nullptr, &opts, "fetch") < 0) {
                throw std::runtime_error(NetworkError("Fetch failed", ctx));
            }
            std::string name = remoteName.empty() ? DefaultRemoteName(repo) : remoteName;
            git_remote_free(remote);
            git_repository_free(repo);
            JsonBuilder json;
            json.BeginObject();
            json.Pair("remote", name);
            json.Pair("status", "fetched");
            json.EndObject();
            return json.Take();
        } catch (...) {
            if (remote) git_remote_free(remote);
            git_repository_free(repo);
            throw;
        }
    }

    std::string Pull(int repoId, const std::string &remoteName, const std::string &branchName,
                     const std::string &username, const std::string &password,
                     const ProxyConfig &proxy, const ProgressReporter &progress)
    {
        std::string path = GetRepositoryManager().Path(repoId);
        if (path.empty()) throw std::runtime_error("Repository not found");
        git_repository *repo = nullptr;
        Check(git_repository_open(&repo, path.c_str()), "Unable to open repository");
        git_remote *remote = nullptr;
        git_reference *headRef = nullptr;
        git_reference *remoteRef = nullptr;
        git_annotated_commit *annotated = nullptr;
        git_object *targetObj = nullptr;
        git_signature *sig = nullptr;
        git_index *index = nullptr;
        git_tree *tree = nullptr;
        git_commit *headCommit = nullptr;

        try {
            std::string resolvedRemote = remoteName.empty() ? DefaultRemoteName(repo) : remoteName;
            remote = LookupRemote(repo, resolvedRemote);
            RemoteContext ctx;
            ctx.username = username;
            ctx.password = password;
            ctx.progress = progress;

            git_fetch_options fetchOpts;
            Check(git_fetch_options_init(&fetchOpts, GIT_FETCH_OPTIONS_VERSION), "fetch options init");
            SetupCallbacks(fetchOpts.callbacks, ctx);
            ApplyProxy(fetchOpts.proxy_opts, proxy);
            if (git_remote_fetch(remote, nullptr, &fetchOpts, "pull: Fetching") < 0) {
                throw std::runtime_error(NetworkError("Fetch failed", ctx));
            }

            Check(git_repository_head(&headRef, repo), "No branch checked out");
            const char *headName = nullptr;
            Check(git_branch_name(&headName, headRef), "Unable to get branch name");
            std::string branch = branchName.empty() ? (headName ? headName : "") : branchName;
            std::string trackingRef = "refs/remotes/" + resolvedRemote + "/" + branch;
            Check(git_reference_lookup(&remoteRef, repo, trackingRef.c_str()),
                  ("Remote tracking branch not found: " + trackingRef).c_str());
            Check(git_annotated_commit_from_ref(&annotated, repo, remoteRef),
                  "Unable to resolve remote commit");

            git_merge_analysis_t analysis = GIT_MERGE_ANALYSIS_NONE;
            git_merge_preference_t preference = GIT_MERGE_PREFERENCE_NONE;
            const git_annotated_commit *heads[1] = {annotated};
            Check(git_merge_analysis(&analysis, &preference, repo, heads, 1),
                  "Unable to analyze merge");

            std::string status;
            std::string oid;
            if (analysis & GIT_MERGE_ANALYSIS_UP_TO_DATE) {
                status = "up-to-date";
                oid = OidToString(git_annotated_commit_id(annotated));
            } else if (analysis & GIT_MERGE_ANALYSIS_FASTFORWARD ||
                       analysis & GIT_MERGE_ANALYSIS_UNBORN) {
                Check(git_reference_peel(&targetObj, remoteRef, GIT_OBJ_COMMIT),
                      "Unable to resolve target commit");
                CheckoutCommit(repo, targetObj);
                git_reference *updated = nullptr;
                Check(git_reference_set_target(&updated, headRef,
                                               git_annotated_commit_id(annotated),
                                               "pull: Fast-forward"),
                      "Unable to fast-forward branch");
                git_reference_free(updated);
                status = "fast-forward";
                oid = OidToString(git_annotated_commit_id(annotated));
            } else if (analysis & GIT_MERGE_ANALYSIS_NORMAL) {
                git_merge_options mergeOpts;
                Check(git_merge_options_init(&mergeOpts, GIT_MERGE_OPTIONS_VERSION), "merge opts init");
                git_checkout_options checkoutOpts;
                Check(git_checkout_options_init(&checkoutOpts, GIT_CHECKOUT_OPTIONS_VERSION), "checkout init");
                checkoutOpts.checkout_strategy = GIT_CHECKOUT_SAFE;
                Check(git_merge(repo, heads, 1, &mergeOpts, &checkoutOpts), "Merge failed");
                if (git_repository_state(repo) == GIT_REPOSITORY_STATE_MERGE) {
                    throw std::runtime_error("Pull produced conflicts. Resolve them before committing.");
                }
                Check(git_repository_index(&index, repo), "Unable to open index");
                git_oid treeOid;
                Check(git_index_write_tree(&treeOid, index), "Unable to write merge tree");
                Check(git_tree_lookup(&tree, repo, &treeOid), "Unable to lookup merge tree");
                Check(git_reference_peel(&targetObj, headRef, GIT_OBJ_COMMIT), "Unable to resolve HEAD");
                headCommit = reinterpret_cast<git_commit *>(targetObj);
                git_commit *theirCommit = nullptr;
                Check(git_commit_lookup(&theirCommit, repo, git_annotated_commit_id(annotated)),
                      "Unable to lookup incoming commit");
                Check(FillSignature(&sig, repo, "", ""), "Unable to create signature");
                std::string msg = "Merge branch '" + resolvedRemote + "/" + branch + "'";
                const git_commit *parents[2] = {headCommit, theirCommit};
                git_oid mergeOid;
                Check(git_commit_create(&mergeOid, repo, "HEAD", sig, sig, nullptr,
                                        msg.c_str(), tree, 2, parents),
                      "Unable to create merge commit");
                Check(git_repository_state_cleanup(repo), "Unable to cleanup merge state");
                status = "merged";
                oid = OidToString(&mergeOid);
                git_commit_free(theirCommit);
            } else {
                throw std::runtime_error("Unable to pull: no fast-forward or merge path available");
            }

            JsonBuilder json;
            json.BeginObject();
            json.Pair("status", status);
            json.Pair("oid", oid);
            json.Pair("remote", resolvedRemote);
            json.EndObject();

            if (index) git_index_free(index);
            if (tree) git_tree_free(tree);
            if (sig) git_signature_free(sig);
            if (headCommit) git_commit_free(headCommit);
            if (targetObj && !headCommit) git_object_free(targetObj);
            if (annotated) git_annotated_commit_free(annotated);
            if (remoteRef) git_reference_free(remoteRef);
            if (headRef) git_reference_free(headRef);
            git_remote_free(remote);
            git_repository_free(repo);
            return json.Take();
        } catch (...) {
            if (index) git_index_free(index);
            if (tree) git_tree_free(tree);
            if (sig) git_signature_free(sig);
            if (headCommit) git_commit_free(headCommit);
            else if (targetObj) git_object_free(targetObj);
            if (annotated) git_annotated_commit_free(annotated);
            if (remoteRef) git_reference_free(remoteRef);
            if (headRef) git_reference_free(headRef);
            if (remote) git_remote_free(remote);
            git_repository_free(repo);
            throw;
        }
    }

    std::string Push(int repoId, const std::string &remoteName, const std::string &branchName,
                     const std::string &username, const std::string &password,
                     const ProxyConfig &proxy, const ProgressReporter &progress)
    {
        std::string path = GetRepositoryManager().Path(repoId);
        if (path.empty()) throw std::runtime_error("Repository not found");
        git_repository *repo = nullptr;
        Check(git_repository_open(&repo, path.c_str()), "Unable to open repository");
        git_remote *remote = nullptr;
        try {
            std::string resolvedRemote = remoteName.empty() ? DefaultRemoteName(repo) : remoteName;
            remote = LookupRemote(repo, resolvedRemote);
            std::string branch = branchName.empty() ? HeadBranchName(repo) : branchName;
            if (branch.empty()) throw std::runtime_error("No branch to push");

            RemoteContext ctx;
            ctx.username = username;
            ctx.password = password;
            ctx.progress = progress;

            std::string refspec = "refs/heads/" + branch + ":refs/heads/" + branch;
            std::vector<std::string> specs = {refspec};
            PathSpec spec(specs);

            git_push_options opts;
            Check(git_push_options_init(&opts, GIT_PUSH_OPTIONS_VERSION), "push options init");
            SetupCallbacks(opts.callbacks, ctx);
            ApplyProxy(opts.proxy_opts, proxy);
            int err = git_remote_push(remote, &spec.array, &opts);
            if (err < 0 || !ctx.pushRejection.empty()) {
                if (ctx.pushRejection.empty()) {
                    throw std::runtime_error(NetworkError("Push failed", ctx));
                }
                std::string rejection = "Push rejected: " + ctx.pushRejection;
                if (!ctx.pushRemoteMessage.empty()) {
                    rejection += "\nRemote: " + ctx.pushRemoteMessage;
                }
                throw std::runtime_error(rejection);
            }
            git_remote_free(remote);
            if (!branchName.empty()) {
                git_config *cfg = nullptr;
                if (git_repository_config(&cfg, repo) == 0) {
                    git_config_set_string(cfg, ("branch." + branch + ".remote").c_str(),
                                          resolvedRemote.c_str());
                    git_config_set_string(cfg, ("branch." + branch + ".merge").c_str(),
                                          ("refs/heads/" + branch).c_str());
                    git_config_free(cfg);
                }
            }
            git_repository_free(repo);

            JsonBuilder json;
            json.BeginObject();
            json.Pair("status", "success");
            json.Pair("remote", resolvedRemote);
            json.Pair("branch", branch);
            json.EndObject();
            return json.Take();
        } catch (...) {
            if (remote) git_remote_free(remote);
            git_repository_free(repo);
            throw;
        }
    }

    // ---------------------------------------------------------------------------
    // Branch checkout / merge / conflicts / stash
    // ---------------------------------------------------------------------------
    static int ResolveCommitish(git_repository *repo, const std::string &name,
                                git_commit **out, bool *isRemote = nullptr)
    {
        if (isRemote) *isRemote = false;
        std::vector<std::string> candidates;
        if (name.empty()) {
            candidates.push_back("HEAD");
        } else {
            candidates.push_back(name);
            candidates.push_back("refs/heads/" + name);
            candidates.push_back("refs/remotes/" + name);
        }
        for (const auto &candidate : candidates) {
            git_object *obj = nullptr;
            if (git_revparse_single(&obj, repo, candidate.c_str()) == 0) {
                git_object *peeled = nullptr;
                int err = git_object_peel(&peeled, obj, GIT_OBJ_COMMIT);
                git_object_free(obj);
                if (err == 0) {
                    *out = reinterpret_cast<git_commit *>(peeled);
                    if (isRemote) {
                        *isRemote = candidate.rfind("refs/remotes/", 0) == 0 ||
                                    name.rfind("origin/", 0) == 0;
                    }
                    return 0;
                }
            }
        }
        return GIT_ENOTFOUND;
    }

    static void ReadAheadBehind(git_repository *repo, const git_oid *local,
                                const git_oid *remote, size_t &ahead, size_t &behind)
    {
        ahead = 0;
        behind = 0;
        if (local && remote) {
            git_graph_ahead_behind(&ahead, &behind, repo, local, remote);
        }
    }

    static void AppendDiffSummary(JsonBuilder &json, git_repository *repo,
                                  const git_oid *fromOid, const git_oid *toOid)
    {
        git_tree *fromTree = nullptr, *toTree = nullptr;
        git_commit *fromCommit = nullptr, *toCommit = nullptr;
        if (fromOid && git_commit_lookup(&fromCommit, repo, fromOid) == 0) {
            git_commit_tree(&fromTree, fromCommit);
        }
        if (toOid && git_commit_lookup(&toCommit, repo, toOid) == 0) {
            git_commit_tree(&toTree, toCommit);
        }
        git_diff *diff = nullptr;
        git_diff_options opts;
        git_diff_options_init(&opts, GIT_DIFF_OPTIONS_VERSION);
        int err = git_diff_tree_to_tree(&diff, repo, fromTree, toTree, &opts);
        if (err == 0) {
            DiffContext ctx;
            if (git_diff_foreach(diff, DiffFileCb, nullptr, DiffHunkCb, DiffLineCb, &ctx) == 0) {
                for (const auto &file : ctx.files) {
                    json.BeginObject();
                    json.Pair("path", file.path.empty() ? file.oldPath : file.path);
                    json.Pair("status", DeltaStatusLabel(file.status));
                    json.PairBool("binary", file.binary);
                    json.PairNum("additions", file.additions);
                    json.PairNum("deletions", file.deletions);
                    json.EndObject();
                }
            }
            git_diff_free(diff);
        }
        if (fromTree) git_tree_free(fromTree);
        if (toTree) git_tree_free(toTree);
        if (fromCommit) git_commit_free(fromCommit);
        if (toCommit) git_commit_free(toCommit);
    }

    static void AppendStatusEntries(JsonBuilder &json, const std::vector<StatusEntry> &entries)
    {
        json.BeginArray();
        for (const auto &entry : entries) {
            bool staged = (entry.flags & kIndexStatusMask) != 0;
            bool unstaged = (entry.flags & kWorkdirStatusMask) != 0;
            json.BeginObject();
            json.Pair("path", entry.path);
            json.Pair("status", StatusLabel(entry.flags));
            json.PairBool("staged", staged);
            json.PairBool("unstaged", unstaged);
            json.PairBool("untracked", (entry.flags & GIT_STATUS_WT_NEW) != 0);
            json.EndObject();
        }
        json.EndArray();
    }

    static std::string BlobContent(git_repository *repo, const git_oid *oid,
                                   bool &binary, bool &truncated)
    {
        binary = false;
        truncated = false;
        if (!oid || git_oid_is_zero(oid)) return "";
        git_blob *blob = nullptr;
        if (git_blob_lookup(&blob, repo, oid) != 0) return "";
        const void *raw = git_blob_rawcontent(blob);
        git_off_t size = git_blob_rawsize(blob);
        const size_t maxBytes = 256 * 1024;
        std::string result;
        if (raw && size > 0) {
            binary = git_blob_is_binary(blob) == 1;
            size_t take = static_cast<size_t>(size);
            if (take > maxBytes) {
                take = maxBytes;
                truncated = true;
            }
            result.assign(static_cast<const char *>(raw), take);
        }
        git_blob_free(blob);
        return result;
    }

    static void AppendConflictsJson(JsonBuilder &json, git_repository *repo)
    {
        git_index *index = nullptr;
        if (git_repository_index(&index, repo) != 0) {
            throw std::runtime_error("Unable to open index");
        }
        git_index_conflict_iterator *iter = nullptr;
        Check(git_index_conflict_iterator_new(&iter, index), "Unable to iterate conflicts");

        json.BeginArray();
        const git_index_entry *ancestor = nullptr, *our = nullptr, *their = nullptr;
        while (git_index_conflict_next(&ancestor, &our, &their, iter) == 0) {
            const git_index_entry *primary = our ? our : (their ? their : ancestor);
            if (!primary || !primary->path) continue;
            bool aBin = false, aTrunc = false, oBin = false, oTrunc = false, tBin = false, tTrunc = false;
            std::string baseText = BlobContent(repo, ancestor ? &ancestor->id : nullptr, aBin, aTrunc);
            std::string ourText = BlobContent(repo, our ? &our->id : nullptr, oBin, oTrunc);
            std::string theirText = BlobContent(repo, their ? &their->id : nullptr, tBin, tTrunc);
            json.BeginObject();
            json.Pair("path", primary->path);
            json.Pair("base", baseText);
            json.Pair("ours", ourText);
            json.Pair("theirs", theirText);
            json.Pair("baseOid", ancestor ? OidToString(&ancestor->id) : "");
            json.Pair("oursOid", our ? OidToString(&our->id) : "");
            json.Pair("theirsOid", their ? OidToString(&their->id) : "");
            json.PairBool("binary", aBin || oBin || tBin);
            json.PairBool("truncated", aTrunc || oTrunc || tTrunc);
            json.EndObject();
        }
        json.EndArray();
        git_index_conflict_iterator_free(iter);
        git_index_free(index);
    }

    static void WriteWorkdirFile(git_repository *repo, const std::string &path,
                                 const std::string &content)
    {
        const char *workdir = git_repository_workdir(repo);
        if (!workdir) throw std::runtime_error("Bare repository has no working directory");
        std::string full = std::string(workdir) + path;
        size_t slash = full.find_last_of("/\\");
        if (slash != std::string::npos) {
            std::string dir = full.substr(0, slash);
            std::filesystem::create_directories(dir);
        }
        std::ofstream out(full, std::ios::binary | std::ios::trunc);
        if (!out) throw std::runtime_error("Unable to write " + path);
        out.write(content.data(), static_cast<std::streamsize>(content.size()));
    }

    static std::string CreateMergeCommitFromState(git_repository *repo, std::string message)
    {
        git_index *index = nullptr;
        Check(git_repository_index(&index, repo), "Unable to open index");
        bool hasConflicts = git_index_has_conflicts(index) == 1;
        git_index_free(index);
        if (hasConflicts) {
            throw std::runtime_error("Conflicts remain unresolved");
        }

        git_index *writeIndex = nullptr;
        Check(git_repository_index(&writeIndex, repo), "Unable to open index");
        git_oid treeOid;
        Check(git_index_write_tree(&treeOid, writeIndex), "Unable to write merge tree");
        git_index_free(writeIndex);
        git_tree *tree = nullptr;
        Check(git_tree_lookup(&tree, repo, &treeOid), "Unable to lookup merge tree");

        git_object *headObj = nullptr;
        Check(git_revparse_single(&headObj, repo, "HEAD"), "Unable to resolve HEAD");
        git_commit *headCommit = reinterpret_cast<git_commit *>(headObj);

        std::vector<git_oid> mergeHeads;
        auto headCb = [](const git_oid *oid, void *payload) -> int {
            static_cast<std::vector<git_oid> *>(payload)->push_back(*oid);
            return 0;
        };
        Check(git_repository_mergehead_foreach(repo, headCb, &mergeHeads),
              "Unable to read MERGE_HEAD");
        if (mergeHeads.empty()) {
            git_tree_free(tree);
            git_object_free(headObj);
            throw std::runtime_error("No merge in progress");
        }

        std::vector<git_commit *> parents;
        parents.push_back(headCommit);
        for (const auto &oid : mergeHeads) {
            git_commit *parent = nullptr;
            if (git_commit_lookup(&parent, repo, &oid) == 0) {
                parents.push_back(parent);
            }
        }
        git_signature *sig = nullptr;
        int sigErr = FillSignature(&sig, repo, "", "");
        git_oid commitOid;
        int commitErr = sigErr < 0 ? sigErr : 0;
        if (commitErr == 0) {
            if (message.empty()) {
                message = "Merge branch into " + HeadBranchName(repo);
            }
            std::vector<const git_commit *> parentPtrs;
            for (auto *p : parents) parentPtrs.push_back(p);
            commitErr = git_commit_create(&commitOid, repo, "HEAD", sig, sig, nullptr,
                                          message.c_str(), tree, parentPtrs.size(),
                                          parentPtrs.data());
        }
        std::string errMsg = commitErr < 0 ? LastGitError("Unable to create merge commit") : "";
        if (sig) git_signature_free(sig);
        for (size_t i = 1; i < parents.size(); ++i) git_commit_free(parents[i]);
        git_tree_free(tree);
        git_object_free(headObj);
        if (commitErr < 0) throw std::runtime_error(errMsg);
        Check(git_repository_state_cleanup(repo), "Unable to finish merge state");
        return OidToString(&commitOid);
    }

    std::string AnalyzeCheckout(int repoId, const std::string &target)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) throw std::runtime_error("Repository not found");
        if (target.empty()) throw std::runtime_error("Target branch is required");

        git_commit *currentCommit = nullptr;
        git_commit *targetCommit = nullptr;
        bool targetIsRemote = false;
        if (git_revparse_single(reinterpret_cast<git_object **>(&currentCommit), repo, "HEAD") != 0) {
            currentCommit = nullptr;
        }
        Check(ResolveCommitish(repo, target, &targetCommit, &targetIsRemote),
              ("Branch not found: " + target).c_str());

        size_t ahead = 0, behind = 0;
        ReadAheadBehind(repo, currentCommit ? git_commit_id(currentCommit) : nullptr,
                        git_commit_id(targetCommit), ahead, behind);

        auto entries = CollectStatus(repo);
        bool needStash = !entries.empty();

        git_checkout_options opts;
        Check(git_checkout_options_init(&opts, GIT_CHECKOUT_OPTIONS_VERSION), "checkout init");
        opts.checkout_strategy = GIT_CHECKOUT_SAFE | GIT_CHECKOUT_DRY_RUN;
        std::vector<std::string> blockingFiles;
        opts.notify_flags = GIT_CHECKOUT_NOTIFY_CONFLICT;
        opts.notify_cb = [](git_checkout_notify_t why, const char *path,
                            const git_diff_file *, const git_diff_file *, const git_diff_file *,
                            void *payload) -> int {
            if (why == GIT_CHECKOUT_NOTIFY_CONFLICT && path) {
                static_cast<std::vector<std::string> *>(payload)->push_back(path);
            }
            return 0;
        };
        opts.notify_payload = &blockingFiles;
        int dryRun = git_checkout_tree(repo, reinterpret_cast<git_object *>(targetCommit), &opts);
        bool canSwitch = dryRun == 0;

        git_index *index = nullptr;
        bool hasConflicts = false;
        if (git_repository_index(&index, repo) == 0) {
            hasConflicts = git_index_has_conflicts(index) == 1;
            git_index_free(index);
        }
        bool inMerge = git_repository_state(repo) == GIT_REPOSITORY_STATE_MERGE;

        JsonBuilder json;
        json.BeginObject();
        json.Pair("currentBranch", HeadBranchName(repo));
        json.Pair("targetBranch", target);
        json.PairBool("targetIsRemote", targetIsRemote);
        json.PairNum("ahead", static_cast<long long>(ahead));
        json.PairNum("behind", static_cast<long long>(behind));
        json.PairBool("needStash", needStash);
        json.PairBool("canSwitch", canSwitch && !inMerge && !hasConflicts);
        json.PairBool("inMerge", inMerge);
        json.PairBool("hasConflicts", hasConflicts);
        json.Key("files");
        AppendStatusEntries(json, entries);
        json.Key("blockingFiles");
        json.BeginArray();
        for (const auto &path : blockingFiles) json.Str(path);
        json.EndArray();
        json.EndObject();

        git_commit_free(targetCommit);
        if (currentCommit) git_commit_free(currentCommit);
        return json.Take();
    }

    std::string AnalyzeMerge(int repoId, const std::string &source, const std::string &target)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) throw std::runtime_error("Repository not found");
        if (source.empty()) throw std::runtime_error("Source branch is required");

        git_commit *sourceCommit = nullptr, *targetCommit = nullptr;
        Check(ResolveCommitish(repo, source, &sourceCommit),
              ("Source branch not found: " + source).c_str());
        Check(ResolveCommitish(repo, target, &targetCommit),
              ("Target branch not found: " + target).c_str());

        git_oid baseOid;
        bool hasBase = git_merge_base(&baseOid, repo,
                                      git_commit_id(targetCommit),
                                      git_commit_id(sourceCommit)) == 0;
        git_annotated_commit *annotated = nullptr;
        Check(git_annotated_commit_lookup(&annotated, repo, git_commit_id(sourceCommit)),
              "Unable to create annotated commit");
        git_merge_analysis_t analysis = GIT_MERGE_ANALYSIS_NONE;
        git_merge_preference_t preference = GIT_MERGE_PREFERENCE_NONE;
        const git_annotated_commit *heads[1] = {annotated};
        Check(git_merge_analysis(&analysis, &preference, repo, heads, 1),
              "Unable to analyze merge");

        std::string status;
        if (analysis & GIT_MERGE_ANALYSIS_UP_TO_DATE) status = "up-to-date";
        else if (analysis & GIT_MERGE_ANALYSIS_FASTFORWARD) status = "fast-forward";
        else if (analysis & GIT_MERGE_ANALYSIS_NORMAL) status = "normal";
        else status = "not-mergeable";

        size_t ahead = 0, behind = 0;
        ReadAheadBehind(repo, git_commit_id(sourceCommit), git_commit_id(targetCommit),
                        ahead, behind);

        JsonBuilder json;
        json.BeginObject();
        json.Pair("status", status);
        json.Pair("source", source);
        json.Pair("target", target);
        json.Pair("baseOid", hasBase ? OidToString(&baseOid) : "");
        json.PairNum("ahead", static_cast<long long>(ahead));
        json.PairNum("behind", static_cast<long long>(behind));
        json.Key("files");
        json.BeginArray();
        AppendDiffSummary(json, repo, hasBase ? &baseOid : nullptr, git_commit_id(sourceCommit));
        json.EndArray();
        json.EndObject();

        git_annotated_commit_free(annotated);
        git_commit_free(sourceCommit);
        git_commit_free(targetCommit);
        return json.Take();
    }

    std::string MergeBranch(int repoId, const std::string &source, const std::string &message)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) throw std::runtime_error("Repository not found");
        if (source.empty()) throw std::runtime_error("Source branch is required");
        if (git_repository_state(repo) != GIT_REPOSITORY_STATE_NONE) {
            throw std::runtime_error("Another merge or rebase is already in progress");
        }

        git_commit *sourceCommit = nullptr;
        Check(ResolveCommitish(repo, source, &sourceCommit),
              ("Source branch not found: " + source).c_str());
        git_annotated_commit *annotated = nullptr;
        Check(git_annotated_commit_lookup(&annotated, repo, git_commit_id(sourceCommit)),
              "Unable to create annotated commit");
        git_merge_analysis_t analysis = GIT_MERGE_ANALYSIS_NONE;
        git_merge_preference_t preference = GIT_MERGE_PREFERENCE_NONE;
        const git_annotated_commit *heads[1] = {annotated};
        Check(git_merge_analysis(&analysis, &preference, repo, heads, 1),
              "Unable to analyze merge");

        JsonBuilder json;
        json.BeginObject();
        if (analysis & GIT_MERGE_ANALYSIS_UP_TO_DATE) {
            json.Pair("status", "up-to-date");
            json.Pair("oid", OidToString(git_commit_id(sourceCommit)));
        } else if (analysis & GIT_MERGE_ANALYSIS_FASTFORWARD ||
                   analysis & GIT_MERGE_ANALYSIS_UNBORN) {
            CheckoutCommit(repo, reinterpret_cast<git_object *>(sourceCommit));
            git_reference *head = nullptr;
            if (git_repository_head(&head, repo) == 0) {
                git_reference *updated = nullptr;
                Check(git_reference_set_target(&updated, head, git_commit_id(sourceCommit),
                                               "merge: Fast-forward"),
                      "Unable to fast-forward HEAD");
                git_reference_free(updated);
                git_reference_free(head);
            } else {
                Check(git_repository_set_head_detached(repo, git_commit_id(sourceCommit)),
                      "Unable to detach HEAD");
            }
            json.Pair("status", "fast-forward");
            json.Pair("oid", OidToString(git_commit_id(sourceCommit)));
        } else if (analysis & GIT_MERGE_ANALYSIS_NORMAL) {
            git_merge_options mergeOpts;
            Check(git_merge_options_init(&mergeOpts, GIT_MERGE_OPTIONS_VERSION), "merge opts init");
            git_checkout_options checkoutOpts;
            Check(git_checkout_options_init(&checkoutOpts, GIT_CHECKOUT_OPTIONS_VERSION),
                  "checkout init");
            checkoutOpts.checkout_strategy = GIT_CHECKOUT_SAFE;
            int mergeErr = git_merge(repo, heads, 1, &mergeOpts, &checkoutOpts);
            if (mergeErr != 0 && mergeErr != GIT_ECONFLICT) {
                Check(mergeErr, "Merge failed");
            }
            git_index *mergeIndex = nullptr;
            Check(git_repository_index(&mergeIndex, repo), "Unable to open index");
            bool hasConflicts = git_index_has_conflicts(mergeIndex) == 1;
            git_index_free(mergeIndex);
            if (hasConflicts) {
                json.Pair("status", "conflicts");
                json.Key("conflicts");
                AppendConflictsJson(json, repo);
            } else {
                std::string mergeMessage = message.empty()
                    ? "Merge branch '" + source + "' into " + HeadBranchName(repo)
                    : message;
                std::string oid = CreateMergeCommitFromState(repo, mergeMessage);
                json.Pair("status", "merged");
                json.Pair("oid", oid);
            }
        } else {
            throw std::runtime_error("Branches cannot be merged (unrelated histories)");
        }
        json.EndObject();
        git_annotated_commit_free(annotated);
        git_commit_free(sourceCommit);
        return json.Take();
    }

    std::string GetConflicts(int repoId)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) throw std::runtime_error("Repository not found");
        bool inMerge = git_repository_state(repo) == GIT_REPOSITORY_STATE_MERGE;
        JsonBuilder json;
        json.BeginObject();
        json.PairBool("inMerge", inMerge);
        json.Key("files");
        AppendConflictsJson(json, repo);
        json.EndObject();
        return json.Take();
    }

    std::string ResolveConflict(int repoId, const std::string &path, const std::string &choice)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) throw std::runtime_error("Repository not found");
        if (path.empty()) throw std::runtime_error("File path is required");
        if (choice != "ours" && choice != "theirs") {
            throw std::runtime_error("Choice must be 'ours' or 'theirs'");
        }
        git_index *index = nullptr;
        Check(git_repository_index(&index, repo), "Unable to open index");
        const git_index_entry *ancestor = nullptr, *our = nullptr, *their = nullptr;
        int conflictErr = git_index_conflict_get(&ancestor, &our, &their, index, path.c_str());
        if (conflictErr < 0) {
            git_index_free(index);
            throw std::runtime_error("Conflict not found for " + path);
        }
        const git_index_entry *chosen = choice == "ours" ? our : their;
        bool missing = !chosen || git_oid_is_zero(&chosen->id);
        // Copy OID and mode before git_index_conflict_remove frees the conflict entries.
        git_oid chosenOid = {};
        uint32_t chosenMode = GIT_FILEMODE_BLOB;
        if (!missing) {
            chosenOid = chosen->id;
            chosenMode = chosen->mode;
        }
        bool binary = false, truncated = false;
        std::string content = missing ? "" : BlobContent(repo, &chosenOid, binary, truncated);
        git_oid blobOid;
        if (missing) {
            Check(git_blob_create_from_buffer(&blobOid, repo, "", 0),
                  "Unable to create empty blob");
        }
        if (!binary) WriteWorkdirFile(repo, path, content);
        Check(git_index_conflict_remove(index, path.c_str()), "Unable to clear conflict");
        git_index_entry ie;
        std::memset(&ie, 0, sizeof(ie));
        ie.path = path.c_str();
        ie.id = missing ? blobOid : chosenOid;
        ie.mode = missing ? GIT_FILEMODE_BLOB : chosenMode;
        ie.flags = 0;
        Check(git_index_add(index, &ie), "Unable to resolve conflict");
        Check(git_index_write(index), "Unable to write index");
        git_index_free(index);
        JsonBuilder json;
        json.BeginObject();
        json.Pair("resolved", path);
        json.Pair("choice", choice);
        json.EndObject();
        return json.Take();
    }

    std::string ResolveConflictWithContent(int repoId, const std::string &path,
                                           const std::string &content)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) throw std::runtime_error("Repository not found");
        if (path.empty()) throw std::runtime_error("File path is required");
        git_oid blobOid;
        Check(git_blob_create_from_buffer(&blobOid, repo, content.data(), content.size()),
              "Unable to create blob");
        WriteWorkdirFile(repo, path, content);
        git_index *index = nullptr;
        Check(git_repository_index(&index, repo), "Unable to open index");
        int removeErr = git_index_conflict_remove(index, path.c_str());
        if (removeErr < 0 && removeErr != GIT_ENOTFOUND) {
            git_index_free(index);
            Check(removeErr, "Unable to clear conflict");
        }
        git_index_entry ie;
        std::memset(&ie, 0, sizeof(ie));
        ie.path = path.c_str();
        ie.id = blobOid;
        ie.mode = 0100644;
        ie.flags = 0;
        Check(git_index_add(index, &ie), "Unable to stage resolved file");
        Check(git_index_write(index), "Unable to write index");
        git_index_free(index);
        JsonBuilder json;
        json.BeginObject();
        json.Pair("resolved", path);
        json.Pair("source", "tool");
        json.EndObject();
        return json.Take();
    }

    static std::string CreateCherryPickCommitFromState(git_repository *repo, std::string message);

    std::string ContinueMerge(int repoId, const std::string &message)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) throw std::runtime_error("Repository not found");
        bool cherry = git_repository_state(repo) == GIT_REPOSITORY_STATE_CHERRYPICK;
        std::string oid = cherry ? CreateCherryPickCommitFromState(repo, message)
                                 : CreateMergeCommitFromState(repo, message);
        JsonBuilder json;
        json.BeginObject();
        json.Pair("status", cherry ? "committed" : "merged");
        json.Pair("oid", oid);
        json.EndObject();
        return json.Take();
    }

    std::string AbortMerge(int repoId)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) throw std::runtime_error("Repository not found");
        Check(git_repository_state_cleanup(repo), "Unable to cleanup merge state");
        git_object *headObj = nullptr;
        Check(git_revparse_single(&headObj, repo, "HEAD"), "Unable to resolve HEAD");
        Check(git_reset(repo, headObj, GIT_RESET_HARD, nullptr), "Unable to restore working tree");
        git_object_free(headObj);
        JsonBuilder json;
        json.BeginObject();
        json.PairBool("aborted", true);
        json.EndObject();
        return json.Take();
    }

    std::string StashSave(int repoId, const std::string &message)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) throw std::runtime_error("Repository not found");
        auto entries = CollectStatus(repo);
        if (entries.empty()) throw std::runtime_error("Nothing to stash");
        git_signature *sig = nullptr;
        Check(FillSignature(&sig, repo, "", ""), "Unable to create signature");
        git_oid oid;
        std::string desc = message.empty() ? "eGitUI: WIP on " + HeadBranchName(repo) : message;
        int err = git_stash_save(&oid, repo, sig, desc.c_str(), GIT_STASH_INCLUDE_UNTRACKED);
        git_signature_free(sig);
        Check(err, "Unable to stash changes");
        JsonBuilder json;
        json.BeginObject();
        json.Pair("oid", OidToString(&oid));
        json.Pair("message", desc);
        json.Key("files");
        AppendStatusEntries(json, entries);
        json.EndObject();
        return json.Take();
    }

    std::string StashList(int repoId)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) throw std::runtime_error("Repository not found");
        JsonBuilder json;
        json.BeginArray();
        struct StashListContext { JsonBuilder *builder; git_repository *repo; } ctx{&json, repo};
        auto cb = [](size_t index, const char *message, const git_oid *stash_id,
                     void *payload) -> int {
            auto *context = static_cast<StashListContext *>(payload);
            JsonBuilder *builder = context->builder;
            builder->BeginObject();
            builder->PairNum("index", static_cast<long long>(index));
            builder->Pair("message", message ? message : "");
            builder->Pair("oid", OidToString(stash_id));
            git_commit *commit = nullptr;
            if (git_commit_lookup(&commit, context->repo, stash_id) == 0) {
                builder->PairNum("time", static_cast<long long>(git_commit_time(commit)));
                git_commit_free(commit);
            } else {
                builder->PairNum("time", 0);
            }
            builder->EndObject();
            return 0;
        };
        Check(git_stash_foreach(repo, cb, &ctx), "Unable to list stashes");
        json.EndArray();
        return json.Take();
    }

    std::string StashApply(int repoId, int index, bool pop)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) throw std::runtime_error("Repository not found");
        git_stash_apply_options opts;
        Check(git_stash_apply_options_init(&opts, GIT_STASH_APPLY_OPTIONS_VERSION),
              "stash options init");
        int err = pop ? git_stash_pop(repo, index < 0 ? 0 : static_cast<size_t>(index), &opts)
                      : git_stash_apply(repo, index < 0 ? 0 : static_cast<size_t>(index), &opts);
        bool hasConflicts = false;
        git_index *idx = nullptr;
        if (git_repository_index(&idx, repo) == 0) {
            hasConflicts = git_index_has_conflicts(idx) == 1;
            git_index_free(idx);
        }
        if (err == GIT_ECONFLICT || hasConflicts) {
            JsonBuilder json;
            json.BeginObject();
            json.Pair("status", "conflicts");
            json.EndObject();
            return json.Take();
        }
        Check(err, pop ? "Unable to pop stash" : "Unable to apply stash");
        JsonBuilder json;
        json.BeginObject();
        json.Pair("status", "applied");
        json.PairBool("popped", pop);
        json.EndObject();
        return json.Take();
    }

    std::string StashDrop(int repoId, int index)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) throw std::runtime_error("Repository not found");
        Check(git_stash_drop(repo, index < 0 ? 0 : static_cast<size_t>(index)),
              "Unable to drop stash");
        JsonBuilder json;
        json.BeginObject();
        json.PairBool("dropped", true);
        json.EndObject();
        return json.Take();
    }

    std::string RenameBranch(int repoId, const std::string &oldName, const std::string &newName)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) throw std::runtime_error("Repository not found");
        if (oldName.empty() || newName.empty()) {
            throw std::runtime_error("Both old and new branch names are required");
        }
        int valid = 0;
        Check(git_branch_name_is_valid(&valid, newName.c_str()), "Invalid branch name");
        if (!valid) throw std::runtime_error("Invalid branch name");

        git_reference *ref = nullptr;
        Check(git_branch_lookup(&ref, repo, oldName.c_str(), GIT_BRANCH_LOCAL),
              ("Local branch not found: " + oldName).c_str());
        std::string newRef = "refs/heads/" + newName;
        git_reference *renamed = nullptr;
        int err = git_reference_rename(&renamed, ref, newRef.c_str(), 0, "rename branch");
        git_reference_free(ref);
        if (err < 0) throw std::runtime_error(LastGitError("Unable to rename branch"));
        git_reference_free(renamed);

        git_config *cfg = nullptr;
        if (git_repository_config(&cfg, repo) == 0) {
            for (const char *key : {"remote", "merge"}) {
                std::string oldKey = "branch." + oldName + "." + key;
                std::string newKey = "branch." + newName + "." + key;
                git_config_entry *entry = nullptr;
                if (git_config_get_entry(&entry, cfg, oldKey.c_str()) == 0 && entry->value) {
                    git_config_set_string(cfg, newKey.c_str(), entry->value);
                    git_config_delete_entry(cfg, oldKey.c_str());
                    git_config_entry_free(entry);
                }
            }
            git_config_free(cfg);
        }

        JsonBuilder json;
        json.BeginObject();
        json.Pair("oldName", oldName);
        json.Pair("newName", newName);
        json.EndObject();
        return json.Take();
    }

    static std::string CreateCherryPickCommitFromState(git_repository *repo, std::string message)
    {
        git_index *index = nullptr;
        Check(git_repository_index(&index, repo), "Unable to open index");
        bool hasConflicts = git_index_has_conflicts(index) == 1;
        git_oid treeOid;
        if (!hasConflicts) Check(git_index_write_tree(&treeOid, index), "Unable to write tree");
        git_index_free(index);
        if (hasConflicts) throw std::runtime_error("Conflicts remain unresolved");

        std::string cherryHeadPath = std::string(git_repository_path(repo)) + "CHERRY_PICK_HEAD";
        std::ifstream in(cherryHeadPath);
        std::string oidText;
        std::getline(in, oidText);
        while (!oidText.empty() && (oidText.back() == '\r' || oidText.back() == '\n')) {
            oidText.pop_back();
        }
        git_oid cherryOid;
        Check(git_oid_fromstr(&cherryOid, oidText.c_str()), "Invalid cherry-pick head");
        git_commit *cherryCommit = nullptr;
        Check(git_commit_lookup(&cherryCommit, repo, &cherryOid), "Unable to lookup cherry-pick commit");
        const git_signature *author = git_commit_author(cherryCommit);
        if (message.empty()) message = git_commit_message(cherryCommit) ? git_commit_message(cherryCommit) : "";

        git_tree *tree = nullptr;
        Check(git_tree_lookup(&tree, repo, &treeOid), "Unable to lookup tree");
        git_object *headObj = nullptr;
        Check(git_revparse_single(&headObj, repo, "HEAD"), "Unable to resolve HEAD");
        const git_commit *parent = reinterpret_cast<const git_commit *>(headObj);

        git_signature *committer = nullptr;
        Check(FillSignature(&committer, repo, "", ""), "Unable to create signature");
        git_oid commitOid;
        int err = git_commit_create(&commitOid, repo, "HEAD", author, committer, nullptr,
                                    message.c_str(), tree, 1, &parent);
        git_signature_free(committer);
        git_object_free(headObj);
        git_tree_free(tree);
        git_commit_free(cherryCommit);
        if (err < 0) throw std::runtime_error(LastGitError("Unable to create cherry-pick commit"));
        Check(git_repository_state_cleanup(repo), "Unable to finish cherry-pick state");
        return OidToString(&commitOid);
    }

    std::string CherryPick(int repoId, const std::string &oid)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) throw std::runtime_error("Repository not found");
        git_oid id;
        Check(git_oid_fromstr(&id, oid.c_str()), "Invalid commit OID");
        git_commit *commit = nullptr;
        Check(git_commit_lookup(&commit, repo, &id), "Unable to find commit");

        git_cherrypick_options opts;
        Check(git_cherrypick_options_init(&opts, GIT_CHERRYPICK_OPTIONS_VERSION),
              "cherry-pick options init");
        opts.mainline = git_commit_parentcount(commit) > 1 ? 1 : 0;
        opts.checkout_opts.checkout_strategy = GIT_CHECKOUT_SAFE;
        int err = git_cherrypick(repo, commit, &opts);

        git_index *index = nullptr;
        Check(git_repository_index(&index, repo), "Unable to open index");
        bool hasConflicts = git_index_has_conflicts(index) == 1;
        git_index_free(index);
        if (hasConflicts || err < 0) {
            git_commit_free(commit);
            if (err < 0 && !hasConflicts) {
                git_repository_state_cleanup(repo);
                throw std::runtime_error(LastGitError("Cherry-pick failed"));
            }
            JsonBuilder json;
            json.BeginObject();
            json.Pair("status", "conflicts");
            json.EndObject();
            return json.Take();
        }

        git_index *writeIndex = nullptr;
        Check(git_repository_index(&writeIndex, repo), "Unable to open index");
        git_oid treeOid;
        Check(git_index_write_tree(&treeOid, writeIndex), "Unable to write tree");
        git_index_free(writeIndex);
        git_tree *tree = nullptr;
        Check(git_tree_lookup(&tree, repo, &treeOid), "Unable to lookup tree");
        git_object *headObj = nullptr;
        Check(git_revparse_single(&headObj, repo, "HEAD"), "Unable to resolve HEAD");
        const git_commit *parent = reinterpret_cast<const git_commit *>(headObj);
        git_signature *committer = nullptr;
        Check(FillSignature(&committer, repo, "", ""), "Unable to create signature");
        git_oid commitOid;
        int createErr = git_commit_create(&commitOid, repo, "HEAD",
                                          git_commit_author(commit), committer, nullptr,
                                          git_commit_message(commit), tree, 1, &parent);
        git_signature_free(committer);
        git_object_free(headObj);
        git_tree_free(tree);
        git_commit_free(commit);
        if (createErr < 0) throw std::runtime_error(LastGitError("Unable to create cherry-pick commit"));
        git_repository_state_cleanup(repo);

        JsonBuilder json;
        json.BeginObject();
        json.Pair("status", "committed");
        json.Pair("oid", OidToString(&commitOid));
        json.EndObject();
        return json.Take();
    }

    std::string ResetToCommit(int repoId, const std::string &oid, const std::string &mode)
    {
        git_repository *repo = GetRepositoryManager().Get(repoId);
        if (!repo) throw std::runtime_error("Repository not found");
        git_oid id;
        Check(git_oid_fromstr(&id, oid.c_str()), "Invalid commit OID");
        git_object *target = nullptr;
        Check(git_object_lookup(&target, repo, &id, GIT_OBJ_COMMIT), "Unable to find commit");
        git_reset_t type = GIT_RESET_MIXED;
        if (mode == "soft") type = GIT_RESET_SOFT;
        else if (mode == "hard") type = GIT_RESET_HARD;
        if (type == GIT_RESET_HARD) git_repository_state_cleanup(repo);
        Check(git_reset(repo, target, type, nullptr), "Unable to reset to commit");
        git_object_free(target);

        JsonBuilder json;
        json.BeginObject();
        json.Pair("oid", oid);
        json.Pair("mode", mode.empty() ? "mixed" : mode);
        json.EndObject();
        return json.Take();
    }

    // ---------------------------------------------------------------------------
    // Legacy exports
    // ---------------------------------------------------------------------------
    std::string git_status_api(std::string projectDirectory)
    {
        try {
            git_repository *repo = nullptr;
            Check(git_repository_open(&repo, projectDirectory.c_str()), "Error opening repo");
            git_repository_free(repo);
            return "Stats Generated";
        } catch (const std::exception &e) {
            return e.what();
        }
    }

    std::string git_create_repo(std::string projectDirectory, bool bare)
    {
        try {
            git_repository *repo = nullptr;
            Check(git_repository_init(&repo, projectDirectory.c_str(), bare ? 1 : 0),
                  "Error creating repo");
            git_repository_free(repo);
            return "Repo Created";
        } catch (const std::exception &e) {
            return e.what();
        }
    }
}

#pragma once

#include <napi.h>
#include <git2.h>

#include <functional>
#include <map>
#include <mutex>
#include <string>
#include <vector>

namespace GitAddonAPI
{
    // Minimal JSON builder so the native layer can return structured data over N-API.
    class JsonBuilder
    {
    public:
        static std::string Escape(const std::string &value);

        void BeginObject();
        void EndObject();
        void BeginArray();
        void EndArray();
        void Key(const char *key);
        void Str(const std::string &value);
        void Num(long long value);
        void Bool(bool value);
        void Null();
        void Pair(const char *key, const std::string &value);
        void PairNum(const char *key, long long value);
        void PairBool(const char *key, bool value);
        std::string Take() { return std::move(out_); }

    private:
        void Comma();

        std::string out_;
        std::vector<bool> first_;
    };

    void Check(int error, const char *context);
    std::string LastGitError(const char *context);
    std::string OidToString(const git_oid *oid);
    std::string HeadBranchName(git_repository *repo);
    std::string DefaultRemoteName(git_repository *repo);

    class GitRepositoryManager
    {
    public:
        int Open(const std::string &path);
        git_repository *Get(int repoId) const;
        std::string Path(int repoId) const;
        bool Close(int repoId);

    private:
        mutable std::mutex mutex_;
        int nextRepoId_ = 1;
        std::map<int, std::pair<git_repository *, std::string>> repositories_;
    };

    GitRepositoryManager &GetRepositoryManager();

    // Legacy compatibility exports
    std::string git_status_api(std::string projectDirectory = "");
    std::string git_create_repo(std::string projectDirectory = "", bool bare = false);

    // Core libgit2 operations (all return JSON strings; throw std::runtime_error on failure)
    std::string OpenRepository(const std::string &path);
    std::string CloseRepository(int repoId);
    std::string GetRepositoryInfo(int repoId);
    std::string GetConfig(int repoId);
    std::string GetStatus(int repoId);
    std::string StageFiles(int repoId, const std::vector<std::string> &paths);
    std::string UnstageFiles(int repoId, const std::vector<std::string> &paths);
    std::string DiscardChanges(int repoId, const std::vector<std::string> &paths,
                               bool includeUntracked = false);
    std::string Commit(int repoId, const std::string &message,
                       const std::string &authorName, const std::string &authorEmail);
    std::string ListBranches(int repoId);
    std::string CreateBranch(int repoId, const std::string &name, bool checkout,
                             const std::string &targetOid = "");
    std::string RenameBranch(int repoId, const std::string &oldName, const std::string &newName);
    std::string CherryPick(int repoId, const std::string &oid);
    std::string ResetToCommit(int repoId, const std::string &oid, const std::string &mode);
    std::string CheckoutBranch(int repoId, const std::string &name, bool force = false);
    std::string DeleteBranch(int repoId, const std::string &name, bool force);
    std::string ListCommits(int repoId, const std::string &refName, int limit, int skip);
    std::string GetCommitGraph(int repoId, int limit);
    std::string GetRemotes(int repoId);
    std::string AddRemote(int repoId, const std::string &name, const std::string &url);
    std::string GetDiff(int repoId, const std::string &mode, const std::string &oid,
                        const std::vector<std::string> &paths);

    // Branch checkout / merge / conflict resolution
    std::string AnalyzeCheckout(int repoId, const std::string &target);
    std::string AnalyzeMerge(int repoId, const std::string &source, const std::string &target);
    std::string MergeBranch(int repoId, const std::string &source, const std::string &message);
    std::string GetConflicts(int repoId);
    std::string ResolveConflict(int repoId, const std::string &path, const std::string &choice);
    std::string ResolveConflictWithContent(int repoId, const std::string &path,
                                           const std::string &content);
    std::string ContinueMerge(int repoId, const std::string &message);
    std::string AbortMerge(int repoId);

    // Stash management
    std::string StashSave(int repoId, const std::string &message);
    std::string StashList(int repoId);
    std::string StashApply(int repoId, int index, bool pop);
    std::string StashDrop(int repoId, int index);

    // Network operations (executed on libuv worker thread)
    struct ProxyConfig
    {
        std::string mode = "auto"; // auto | none | specified
        std::string url;
    };

    using ProgressReporter = std::function<void(int received, int total,
                                                const std::string &message)>;
    std::string Clone(const std::string &url, const std::string &localPath,
                      const std::string &branch, const std::string &username,
                      const std::string &password, bool recursiveSubmodules,
                      const ProxyConfig &proxy, const ProgressReporter &progress,
                      bool chunked = false);
    std::string Fetch(int repoId, const std::string &remoteName,
                      const std::string &username, const std::string &password,
                      const ProxyConfig &proxy, const ProgressReporter &progress,
                      bool prune = false);
    std::string Pull(int repoId, const std::string &remoteName, const std::string &branchName,
                     const std::string &username, const std::string &password,
                     const ProxyConfig &proxy, const ProgressReporter &progress);
    std::string Push(int repoId, const std::string &remoteName, const std::string &branchName,
                     const std::string &username, const std::string &password,
                     const ProxyConfig &proxy, const ProgressReporter &progress);

    // N-API bindings
    Napi::Object Init(Napi::Env env, Napi::Object exports);
}

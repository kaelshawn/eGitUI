#include "GitAddonAPI.h"

#include <chrono>
#include <cstdlib>
#include <exception>
#include <iostream>
#include <utility>

namespace GitAddonAPI
{
    namespace
    {
        Napi::Object Options(const Napi::CallbackInfo &info)
        {
            if (info.Length() > 0 && info[0].IsObject()) {
                return info[0].As<Napi::Object>();
            }
            return Napi::Object::New(info.Env());
        }

        std::string GetString(const Napi::Object &obj, const char *key,
                              const std::string &fallback = "")
        {
            if (obj.Has(key) && obj.Get(key).IsString()) {
                return obj.Get(key).As<Napi::String>().Utf8Value();
            }
            return fallback;
        }

        int GetInt(const Napi::Object &obj, const char *key, int fallback = 0)
        {
            if (obj.Has(key) && obj.Get(key).IsNumber()) {
                return obj.Get(key).As<Napi::Number>().Int32Value();
            }
            return fallback;
        }

        bool GetBool(const Napi::Object &obj, const char *key, bool fallback = false)
        {
            if (obj.Has(key) && obj.Get(key).IsBoolean()) {
                return obj.Get(key).As<Napi::Boolean>().Value();
            }
            return fallback;
        }

        std::vector<std::string> GetStrings(const Napi::Object &obj, const char *key)
        {
            std::vector<std::string> result;
            if (!obj.Has(key) || !obj.Get(key).IsArray()) {
                return result;
            }
            Napi::Array arr = obj.Get(key).As<Napi::Array>();
            for (uint32_t i = 0; i < arr.Length(); ++i) {
                Napi::Value value = arr.Get(i);
                if (value.IsString()) {
                    result.push_back(value.As<Napi::String>().Utf8Value());
                }
            }
            return result;
        }

        ProxyConfig GetProxyConfig(const Napi::Object &opts)
        {
            ProxyConfig config;
            config.mode = GetString(opts, "proxyMode", "auto");
            config.url = GetString(opts, "proxyUrl");
            return config;
        }

        template <typename Fn>
        Napi::Value SyncCall(const Napi::CallbackInfo &info, Fn fn)
        {
            Napi::Env env = info.Env();
            try {
                return Napi::String::New(env, fn(Options(info)));
            } catch (const std::exception &e) {
                Napi::Error::New(env, e.what()).ThrowAsJavaScriptException();
                return env.Null();
            }
        }

        class GitAsyncWorker : public Napi::AsyncWorker
        {
        public:
            GitAsyncWorker(Napi::Env env,
                           std::function<std::string(const ProgressReporter &)> work,
                           const Napi::Value &progressCallback)
                : Napi::AsyncWorker(env, "egitui-git"),
                  deferred_(Napi::Promise::Deferred::New(env)),
                  work_(std::move(work))
            {
                if (!progressCallback.IsEmpty() && progressCallback.IsFunction()) {
                    tsfn_ = Napi::ThreadSafeFunction::New(env,
                                                          progressCallback.As<Napi::Function>(),
                                                          "egitui-git-progress", 0, 1);
                    hasProgress_ = true;
                }
            }

            void Execute() override
            {
                try {
                    ProgressReporter reporter;
                    if (hasProgress_) {
                        reporter = [this](int received, int total, const std::string &message) {
                            int percent = lastPercent_ < 0 ? 0 : lastPercent_;
                            if (total > 0 && received >= 0) {
                                percent = static_cast<int>((received * 100) / total);
                                if (percent < 0) percent = 0;
                                if (percent > 100) percent = 100;
                            }
                            if (percent == lastPercent_ && message == lastMessage_) return;
                            bool important =
                                message.rfind("Remote: ", 0) == 0 ||
                                message.rfind("Connecting", 0) == 0 ||
                                message.rfind("Using proxy", 0) == 0 ||
                                message.rfind("Proxy disabled", 0) == 0 ||
                                message.rfind("Cloning submodule", 0) == 0 ||
                                message.rfind("Fetching ", 0) == 0 ||
                                message.rfind("Fetched ", 0) == 0 ||
                                message.rfind("Retrying ", 0) == 0 ||
                                message.rfind("Resuming ", 0) == 0 ||
                                message.rfind("Downloading history chunk", 0) == 0 ||
                                message.rfind("Already downloaded", 0) == 0 ||
                                message.find("cloned") != std::string::npos ||
                                message.find("done") != std::string::npos ||
                                message.find("failed") != std::string::npos;
                            auto now = std::chrono::steady_clock::now();
                            if (!important &&
                                now - lastEmit_ < std::chrono::milliseconds(100)) {
                                return;
                            }
                            lastEmit_ = now;
                            lastPercent_ = percent;
                            lastMessage_ = message;
                            auto *data = new ProgressData{percent, total, received, message};
                            tsfn_.NonBlockingCall(
                                data,
                                [](Napi::Env env, Napi::Function jsCallback,
                                   ProgressData *item) {
                                    Napi::Object payload = Napi::Object::New(env);
                                    payload.Set("percent", Napi::Number::New(env, item->percent));
                                    payload.Set("total", Napi::Number::New(env, item->total));
                                    payload.Set("received", Napi::Number::New(env, item->received));
                                    payload.Set("message", Napi::String::New(env, item->message));
                                    jsCallback.Call({payload});
                                    delete item;
                                });
                        };
                    }
                    result_ = work_(reporter);
                } catch (const std::exception &e) {
                    SetError(e.what());
                }
            }

            void OnOK() override
            {
                ReleaseProgress();
                deferred_.Resolve(Napi::String::New(Env(), result_));
            }

            void OnError(const Napi::Error &error) override
            {
                ReleaseProgress();
                deferred_.Reject(error.Value());
            }

            Napi::Promise Promise() { return deferred_.Promise(); }

        private:
            void ReleaseProgress()
            {
                if (hasProgress_) {
                    tsfn_.Release();
                    hasProgress_ = false;
                }
            }

            struct ProgressData
            {
                int percent;
                int total;
                int received;
                std::string message;
            };

            Napi::Promise::Deferred deferred_;
            std::function<std::string(const ProgressReporter &)> work_;
            Napi::ThreadSafeFunction tsfn_;
            bool hasProgress_ = false;
            int lastPercent_ = -1;
            std::string lastMessage_;
            std::chrono::steady_clock::time_point lastEmit_{};
            std::string result_;
        };

        // All N-API handles must be read on the JS thread; the returned closure
        // only captures plain C++ values and is safe to run on the worker thread.
        using PlainWork = std::function<std::string(const ProgressReporter &)>;
        Napi::Value RunAsync(
            const Napi::CallbackInfo &info,
            std::function<PlainWork(const Napi::Object &)> factory)
        {
            PlainWork work = factory(Options(info));
            Napi::Value progress = info.Length() > 1 ? info[1] : info.Env().Undefined();
            auto *worker = new GitAsyncWorker(info.Env(), std::move(work), progress);
            worker->Queue();
            return worker->Promise();
        }
    } // namespace

    void Libgit2ShutdownWrapper()
    {
        (void)git_libgit2_shutdown();
    }

    Napi::Object Init(Napi::Env env, Napi::Object exports)
    {
        git_libgit2_init();
        std::atexit(Libgit2ShutdownWrapper);

        // Legacy API kept for compatibility with the original demo
        exports.Set("git_status_api", Napi::Function::New(env, [](const Napi::CallbackInfo &info) -> Napi::Value {
            Napi::Env env = info.Env();
            if (info.Length() < 1 || !info[0].IsString()) {
                Napi::TypeError::New(env, "path string expected").ThrowAsJavaScriptException();
                return env.Null();
            }
            return Napi::String::New(env, git_status_api(info[0].As<Napi::String>().Utf8Value()));
        }));

        exports.Set("git_create_repo_api", Napi::Function::New(env, [](const Napi::CallbackInfo &info) -> Napi::Value {
            Napi::Env env = info.Env();
            if (info.Length() < 1 || !info[0].IsString()) {
                Napi::TypeError::New(env, "path string expected").ThrowAsJavaScriptException();
                return env.Null();
            }
            bool bare = info.Length() > 1 && info[1].IsBoolean() && info[1].As<Napi::Boolean>().Value();
            return Napi::String::New(env,
                                     git_create_repo(info[0].As<Napi::String>().Utf8Value(), bare));
        }));

        exports.Set("openRepository", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return OpenRepository(GetString(opts, "path"));
            });
        }));

        exports.Set("closeRepository", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return CloseRepository(GetInt(opts, "repoId", -1));
            });
        }));

        exports.Set("getRepositoryInfo", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return GetRepositoryInfo(GetInt(opts, "repoId", -1));
            });
        }));

        exports.Set("getConfig", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return GetConfig(GetInt(opts, "repoId", -1));
            });
        }));

        exports.Set("getStatus", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return GetStatus(GetInt(opts, "repoId", -1));
            });
        }));

        exports.Set("stageFiles", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return StageFiles(GetInt(opts, "repoId", -1), GetStrings(opts, "paths"));
            });
        }));

        exports.Set("unstageFiles", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return UnstageFiles(GetInt(opts, "repoId", -1), GetStrings(opts, "paths"));
            });
        }));

        exports.Set("discardChanges", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return DiscardChanges(GetInt(opts, "repoId", -1), GetStrings(opts, "paths"),
                                      GetBool(opts, "includeUntracked", false));
            });
        }));

        exports.Set("commit", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return Commit(GetInt(opts, "repoId", -1), GetString(opts, "message"),
                              GetString(opts, "authorName"), GetString(opts, "authorEmail"));
            });
        }));

        exports.Set("listBranches", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return ListBranches(GetInt(opts, "repoId", -1));
            });
        }));

        exports.Set("createBranch", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return CreateBranch(GetInt(opts, "repoId", -1), GetString(opts, "name"),
                                    GetBool(opts, "checkout", false), GetString(opts, "targetOid"));
            });
        }));

        exports.Set("renameBranch", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return RenameBranch(GetInt(opts, "repoId", -1), GetString(opts, "oldName"),
                                    GetString(opts, "newName"));
            });
        }));

        exports.Set("cherryPick", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return CherryPick(GetInt(opts, "repoId", -1), GetString(opts, "oid"));
            });
        }));

        exports.Set("resetToCommit", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return ResetToCommit(GetInt(opts, "repoId", -1), GetString(opts, "oid"),
                                     GetString(opts, "mode", "mixed"));
            });
        }));

        exports.Set("checkoutBranch", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return CheckoutBranch(GetInt(opts, "repoId", -1), GetString(opts, "name"),
                                      GetBool(opts, "force", false));
            });
        }));

        exports.Set("deleteBranch", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return DeleteBranch(GetInt(opts, "repoId", -1), GetString(opts, "name"),
                                    GetBool(opts, "force", false));
            });
        }));

        exports.Set("listCommits", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return ListCommits(GetInt(opts, "repoId", -1), GetString(opts, "branchName"),
                                   GetInt(opts, "limit", 50), GetInt(opts, "skip", 0));
            });
        }));

        exports.Set("getCommitGraph", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return GetCommitGraph(GetInt(opts, "repoId", -1), GetInt(opts, "limit", 200));
            });
        }));

        exports.Set("getRemotes", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return GetRemotes(GetInt(opts, "repoId", -1));
            });
        }));

        exports.Set("addRemote", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return AddRemote(GetInt(opts, "repoId", -1), GetString(opts, "name"),
                                 GetString(opts, "url"));
            });
        }));

        exports.Set("getDiff", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return GetDiff(GetInt(opts, "repoId", -1), GetString(opts, "mode", "unstaged"),
                               GetString(opts, "oid"), GetStrings(opts, "paths"));
            });
        }));

        exports.Set("analyzeCheckout", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return AnalyzeCheckout(GetInt(opts, "repoId", -1), GetString(opts, "target"));
            });
        }));

        exports.Set("analyzeMerge", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return AnalyzeMerge(GetInt(opts, "repoId", -1), GetString(opts, "source"),
                                    GetString(opts, "target"));
            });
        }));

        exports.Set("mergeBranch", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return MergeBranch(GetInt(opts, "repoId", -1), GetString(opts, "source"),
                                   GetString(opts, "message"));
            });
        }));

        exports.Set("getConflicts", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return GetConflicts(GetInt(opts, "repoId", -1));
            });
        }));

        exports.Set("resolveConflict", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return ResolveConflict(GetInt(opts, "repoId", -1), GetString(opts, "path"),
                                       GetString(opts, "choice", "ours"));
            });
        }));

        exports.Set("resolveConflictWithContent", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return ResolveConflictWithContent(GetInt(opts, "repoId", -1),
                                                  GetString(opts, "path"),
                                                  GetString(opts, "content"));
            });
        }));

        exports.Set("continueMerge", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return ContinueMerge(GetInt(opts, "repoId", -1), GetString(opts, "message"));
            });
        }));

        exports.Set("abortMerge", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return AbortMerge(GetInt(opts, "repoId", -1));
            });
        }));

        exports.Set("stashSave", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return StashSave(GetInt(opts, "repoId", -1), GetString(opts, "message"));
            });
        }));

        exports.Set("stashList", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return StashList(GetInt(opts, "repoId", -1));
            });
        }));

        exports.Set("stashApply", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return StashApply(GetInt(opts, "repoId", -1), GetInt(opts, "index", 0),
                                  GetBool(opts, "pop", false));
            });
        }));

        exports.Set("stashDrop", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return SyncCall(info, [](const Napi::Object &opts) {
                return StashDrop(GetInt(opts, "repoId", -1), GetInt(opts, "index", 0));
            });
        }));

        exports.Set("clone", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return RunAsync(info, [](const Napi::Object &opts) -> PlainWork {
                auto url = GetString(opts, "url");
                auto localPath = GetString(opts, "localPath");
                auto branch = GetString(opts, "branch");
                auto username = GetString(opts, "username");
                auto password = GetString(opts, "password");
                auto recursiveSubmodules = GetBool(opts, "recursiveSubmodules", false);
                auto chunked = GetBool(opts, "chunked", false);
                auto proxy = GetProxyConfig(opts);
                return [url, localPath, branch, username, password,
                        recursiveSubmodules, chunked, proxy](const ProgressReporter &progress) {
                    return Clone(url, localPath, branch, username, password,
                                 recursiveSubmodules, proxy, progress, chunked);
                };
            });
        }));

        exports.Set("fetch", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return RunAsync(info, [](const Napi::Object &opts) -> PlainWork {
                auto repoId = GetInt(opts, "repoId", -1);
                auto remote = GetString(opts, "remote");
                auto username = GetString(opts, "username");
                auto password = GetString(opts, "password");
                auto prune = GetBool(opts, "prune", false);
                auto proxy = GetProxyConfig(opts);
                return [repoId, remote, username, password, prune, proxy](const ProgressReporter &progress) {
                    return Fetch(repoId, remote, username, password, proxy, progress, prune);
                };
            });
        }));

        exports.Set("pull", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return RunAsync(info, [](const Napi::Object &opts) -> PlainWork {
                auto repoId = GetInt(opts, "repoId", -1);
                auto remote = GetString(opts, "remote");
                auto branch = GetString(opts, "branch");
                auto username = GetString(opts, "username");
                auto password = GetString(opts, "password");
                auto proxy = GetProxyConfig(opts);
                return [repoId, remote, branch, username, password,
                        proxy](const ProgressReporter &progress) {
                    return Pull(repoId, remote, branch, username, password, proxy, progress);
                };
            });
        }));

        exports.Set("push", Napi::Function::New(env, [](const Napi::CallbackInfo &info) {
            return RunAsync(info, [](const Napi::Object &opts) -> PlainWork {
                auto repoId = GetInt(opts, "repoId", -1);
                auto remote = GetString(opts, "remote");
                auto branch = GetString(opts, "branch");
                auto username = GetString(opts, "username");
                auto password = GetString(opts, "password");
                auto proxy = GetProxyConfig(opts);
                return [repoId, remote, branch, username, password,
                        proxy](const ProgressReporter &progress) {
                    return Push(repoId, remote, branch, username, password, proxy, progress);
                };
            });
        }));

        return exports;
    }

    NODE_API_MODULE(gitaddon, Init)
}

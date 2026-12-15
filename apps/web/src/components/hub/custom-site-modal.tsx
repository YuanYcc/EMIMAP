"use client";

import { Dialog } from "@/components/ui/dialog";
import { requestData, describeFailure } from "@/lib/client/api";
import React, { useEffect, useState } from "react";
import { Loader2, Plus, Save, X } from "lucide-react";
import {
  SITE_CATEGORIES,
  SITE_CATEGORY_LABELS,
  type HubSiteItem,
  type SiteCategory,
} from "@omnikit/shared";

export function CustomSiteModal({
  open,
  editingSite,
  onClose,
  onSaved,
}: {
  open: boolean;
  editingSite: HubSiteItem | null;
  onClose: () => void;
  onSaved: (site: HubSiteItem, isEdit: boolean) => void;
}) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [category, setCategory] = useState<SiteCategory>("custom");
  const [description, setDescription] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editingSite) {
      setName(editingSite.name);
      setUrl(editingSite.url);
      setCategory(editingSite.category);
      setDescription(editingSite.description);
      setTagsInput(editingSite.tags.join(", "));
    } else {
      setName("");
      setUrl("https://");
      setCategory("custom");
      setDescription("");
      setTagsInput("");
    }
    setErrorMsg(null);
  }, [open, editingSite]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);

    const parsedTags = [
      ...new Set(
        tagsInput
          .split(/[,，]/)
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    ];
    if (parsedTags.length > 6 || parsedTags.some((tag) => tag.length > 24)) {
      setErrorMsg("最多 6 个标签，每个不超过 24 个字符。");
      setSubmitting(false);
      return;
    }
    try {
      const endpoint = editingSite
        ? `/api/hub/sites/${editingSite.id}`
        : "/api/hub/sites";
      const method = editingSite ? "PATCH" : "POST";

      const saved = await requestData<HubSiteItem>(endpoint, {
        method,
        body: { name, url, category, description, tags: parsedTags },
      });
      onSaved(saved, Boolean(editingSite));
      onClose();
    } catch (e) {
      setErrorMsg(describeFailure(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      id="custom-site-modal"
      titleId="site-form-heading"
      className="em-form-dialog"
      onClose={() => {
        if (!submitting) onClose();
      }}
    >
      <form onSubmit={handleSubmit} className="site-form">
        <div className="em-section-title">
          <h2 id="site-form-heading">
            {editingSite ? "编辑网址" : "添加自定义网址"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="关闭网址编辑器"
            className="em-icon-btn"
          >
            <X />
          </button>
        </div>
        <label className="em-label">
          网站名称
          <input
            id="site-name-input"
            data-initial-focus
            className="em-control"
            placeholder="例：项目文档"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={60}
          />
        </label>
        <label className="em-label">
          网址
          <input
            type="url"
            id="site-url-input"
            className="em-control"
            autoCapitalize="off"
            autoComplete="off"
            placeholder="https://"
            required
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            maxLength={512}
          />
        </label>
        <label className="em-label">
          信息分类
          <select
            id="site-category-select"
            className="em-control"
            value={category}
            onChange={(e) => setCategory(e.target.value as SiteCategory)}
          >
            {SITE_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {SITE_CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>
        </label>
        <label className="em-label">
          简介
          <textarea
            id="site-desc-input"
            className="em-control"
            value={description}
            required
            rows={3}
            minLength={2}
            maxLength={240}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>
        <label className="em-label">
          标签（可选）
          <input
            id="site-tags-input"
            className="em-control"
            value={tagsInput}
            onChange={(e) => setTagsInput(e.target.value)}
            placeholder="逗号分隔，最多 6 个"
          />
        </label>
        {errorMsg && (
          <div className="em-alert" role="alert" id="custom-site-error">
            {errorMsg}
          </div>
        )}
        <div className="em-actions">
          <button
            type="button"
            className="em-btn"
            disabled={submitting}
            onClick={onClose}
          >
            取消
          </button>
          <button
            id="site-submit-btn"
            className="em-btn em-primary"
            disabled={submitting}
          >
            {submitting ? (
              <Loader2 className="animate-spin" />
            ) : editingSite ? (
              <Save />
            ) : (
              <Plus />
            )}
            {editingSite ? "保存修改" : "确认添加"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

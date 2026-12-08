import { BookmarkPlus, Check, Copy, X } from "lucide-react";
import { useMemo, useState } from "react";
import { getSavedToken } from "../api";

interface BookmarkletModalProps {
  onClose: () => void;
}

export function BookmarkletModal({ onClose }: BookmarkletModalProps) {
  const [serverOrigin, setServerOrigin] = useState(
    () => window.location.origin,
  );
  const [copied, setCopied] = useState(false);
  const token = getSavedToken();

  const bookmarkletCode = useMemo(() => {
    const cleanOrigin = serverOrigin.replace(/\/+$/, "");
    const headersJson = token
      ? `{"Content-Type":"application/json","Authorization":"Bearer ${token}"}`
      : `{"Content-Type":"application/json"}`;

    return `javascript:(()=>{const sel=window.getSelection?String(window.getSelection()).trim():"";const why=prompt("왜 재밌었나요? (한 줄 메모, 비워도 됨)",sel.slice(0,120));if(why===null)return;fetch("${cleanOrigin}/api/items/inbox",{method:"POST",headers:${headersJson},body:JSON.stringify({url:location.href,title:document.title,whyInteresting:why,highlight:sel||undefined})}).then(r=>r.ok?alert("아카이브 Inbox에 저장 완료!"):r.text().then(t=>alert("저장 실패: "+t))).catch(e=>alert("요청 실패: "+e));})();`;
  }, [serverOrigin, token]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(bookmarkletCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-panel modal-compact"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h2>
              <BookmarkPlus size={18} /> 원클릭 Bookmarklet & 모바일 수집
            </h2>
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>
              어떤 웹페이지에서든 클릭 한 번으로 현재 URL과 드래그한 하이라이트를
              Inbox에 저장합니다.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onClose}
            aria-label="Close bookmarklet modal"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <label className="field">
            <span>서버 주소 (HTTPS 원격 주소 권장)</span>
            <input
              value={serverOrigin}
              onChange={(e) => setServerOrigin(e.target.value)}
            />
          </label>

          <div className="bookmarklet-box">
            <p className="muted" style={{ margin: "0 0 10px", fontSize: 13 }}>
              아래 버튼을 브라우저 <strong>북마크바</strong>로 드래그하거나,
              코드를 복사해 북마크 URL에 붙여넣으세요.
            </p>
            <div className="modal-actions">
              <a
                href={bookmarkletCode}
                className="btn btn-primary"
                onClick={(e) => e.preventDefault()}
                draggable
              >
                + Save to Archive
              </a>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void handleCopy()}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? "복사됨" : "코드 복사"}
              </button>
            </div>
          </div>

          <div className="pipeline-block">
            <h3>모바일 (iOS 단축어 / Android HTTP Shortcuts)</h3>
            <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>
              공유 시트에서 URL을 받아 아래 엔드포인트로 POST 전송하면 됩니다.
            </p>
            <pre className="snapshot-pre">{`POST ${serverOrigin.replace(/\/+$/, "")}/api/items/inbox
Authorization: Bearer ${token || "<YOUR_API_TOKEN>"}
Content-Type: application/json

{
  "url": "<공유된 URL>",
  "whyInteresting": "<선택 메모>"
}`}</pre>
          </div>
        </div>
      </div>
    </div>
  );
}

import { useId, useRef, useState } from "react";
import "./Payments.css";

export default function StudentProofField({
  value,
  onChange,
  disabled = false,
}) {
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const reader = useRef(null);
  const hint = useId();
  function selectFile(event) {
    reader.current?.abort();
    const file = event.target.files?.[0];
    setError("");
    onChange(null);
    setReading(false);
    if (!file) return;
    if (
      !["image/jpeg", "image/png", "application/pdf"].includes(file.type) ||
      file.size > 5 * 1024 * 1024 ||
      file.size === 0
    ) {
      setError("Choose a JPG, PNG, or PDF document up to 5 MB.");
      event.target.value = "";
      return;
    }
    const nextReader = new FileReader();
    reader.current = nextReader;
    setReading(true);
    nextReader.onload = () => {
      onChange({
        name: file.name,
        type: file.type,
        data: String(nextReader.result).split(",")[1],
      });
      setReading(false);
    };
    nextReader.onerror = () => {
      setError("Could not read this document. Please select it again.");
      setReading(false);
    };
    nextReader.readAsDataURL(file);
  }
  return (
    <div className="student-proof-field">
      <label className="field">
        Proof of student status
        <input
          type="file"
          accept=".jpg,.jpeg,.png,.pdf"
          required
          disabled={disabled}
          onChange={selectFile}
          aria-describedby={hint}
        />
      </label>
      <p id={hint} className="muted small">
        Upload a current student ID, certificate of registration (COR),
        certificate of enrollment (COE), or another document showing your
        student status. JPG, PNG, or PDF, up to 5 MB. Your document is stored
        privately with your membership. Submit your proof before continuing
        to payment.
      </p>
      {reading && (
        <p role="status" className="muted small">
          Reading document…
        </p>
      )}
      {value && <p className="muted small">Selected: {value.name}</p>}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

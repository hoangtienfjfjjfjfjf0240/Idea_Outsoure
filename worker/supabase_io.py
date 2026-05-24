from pathlib import Path


def download_storage_file(client, bucket: str, storage_path: str, destination: Path):
    destination.parent.mkdir(parents=True, exist_ok=True)
    data = client.storage.from_(bucket).download(storage_path)
    if isinstance(data, str):
        data = data.encode("utf-8")
    destination.write_bytes(data)

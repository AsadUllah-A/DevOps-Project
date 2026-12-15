import argparse
import concurrent.futures
import time
import urllib.error
import urllib.request


def hit_url(url: str) -> int:
    try:
        with urllib.request.urlopen(url, timeout=5) as resp:
            return resp.status
    except urllib.error.HTTPError as err:
        return err.code
    except Exception:
        return 0


def main():
    parser = argparse.ArgumentParser(description="PakCut Load & Error Generator")
    parser.add_argument("--base-url", default="http://localhost:8000", help="Target backend URL")
    parser.add_argument("--mode", choices=["normal", "error"], default="normal")
    parser.add_argument("--duration", type=int, default=30, help="Duration in seconds")
    parser.add_argument("--workers", type=int, default=8, help="Concurrent workers")
    args = parser.parse_args()

    target = f"{args.base_url.rstrip('/')}/api/health"
    if args.mode == "error":
        target = f"{args.base_url.rstrip('/')}/api/debug/fail"

    print(f"Running loadgen ({args.mode}) against {target} for {args.duration}s...")
    end_time = time.time() + args.duration
    counts: dict[int, int] = {}

    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
        while time.time() < end_time:
            futures = [pool.submit(hit_url, target) for _ in range(args.workers)]
            for f in concurrent.futures.as_completed(futures):
                code = f.result()
                counts[code] = counts.get(code, 0) + 1
            time.sleep(0.2)

    print("Completed:", counts)


if __name__ == "__main__":
    main()
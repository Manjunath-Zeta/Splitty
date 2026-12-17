// Legacy receipts stored a public URL. New receipts store their bucket-relative path.
export function billObjectPath(reference: string, projectUrl: string): string | null {
    const publicPrefix = projectUrl.replace(/\/$/, '') + '/storage/v1/object/public/bills/';
    const encoded = projectUrl && reference.startsWith(publicPrefix)
        ? reference.slice(publicPrefix.length)
        : reference;

    let path: string;
    try {
        path = decodeURIComponent(encoded);
    } catch {
        return null;
    }

    const match = /^([a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})\/([\w.-]+)$/i.exec(path);
    return match && match[2] !== '.' && match[2] !== '..' ? path : null;
}
